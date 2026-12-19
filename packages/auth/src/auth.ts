import { createHash, timingSafeEqual } from "node:crypto";
import { BRAND } from "@wakeel/config";
import { AppError, type AuthUser, newId, type SignInRequest, type SignUpRequest } from "@wakeel/contracts";
import {
  accounts,
  type Database,
  deleteSessionsForUser,
  hasPassword,
  hasTwoFactor,
  isUserSuspended,
  recordSignIn,
  sessions,
  twoFactors,
  users,
  verifications,
} from "@wakeel/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { twoFactor } from "better-auth/plugins";
import type { Redis } from "ioredis";
import { csrfTokenFor } from "./csrf";
import { emailLocale, passwordResetEmail, verificationEmail } from "./email/templates";
import type { EmailMessage, EmailReadiness, EmailService } from "./email/transport";
import { createActionLimiter, createAttemptLimiter } from "./rate-limit";

/**
 * Studio sign-in (task 1.2, ADR-001, ADR-015). better-auth owns password hashing and sessions;
 * this module is the only place that imports it. It maps better-auth's errors to our codes, adds
 * the CSRF token and the per-email failure limit, and never exposes better-auth types.
 */

/** What the auth service needs from an HTTP request. */
export interface RequestContext {
  /** Incoming headers; `cookie`, `user-agent` and `origin` are read. */
  headers: Headers;
  /** Client address as the api resolved it (proxy-aware). Replaces any client-sent forwarding header. */
  ip: string;
}

export interface SessionView {
  user: AuthUser;
  sessionId: string;
  expiresAt: Date;
  csrfToken: string;
  /**
   * When the account was created. Deliberately here and not on `AuthUser`: it exists so the api
   * can tell an account made before email verification was enforced from one made after, which is
   * nobody else's business and no reason to widen the public session shape.
   */
  userCreatedAt: Date;
}

/**
 * What signing in produced. With two-factor on, better-auth stops after the password and issues a
 * short-lived challenge cookie instead of a session, so the caller has to be told which happened
 * rather than handed a session that is not there.
 */
export type SignInOutcome = { kind: "session"; session: SessionView } | { kind: "two_factor" };

export interface AuthResult<T> {
  value: T;
  /** `Set-Cookie` values to send with the response. */
  setCookie: string[];
}

export interface AuthService {
  signUp(input: SignUpRequest, ctx: RequestContext): Promise<AuthResult<SessionView>>;
  signIn(input: SignInRequest, ctx: RequestContext): Promise<AuthResult<SignInOutcome>>;
  signOut(ctx: RequestContext): Promise<AuthResult<void>>;
  /** The signed-in session, or `undefined` without a valid cookie. May refresh the cookie. */
  getSession(ctx: RequestContext): Promise<AuthResult<SessionView | undefined>>;
  /** Checks an `X-CSRF-Token` value against the session. */
  verifyCsrf(session: SessionView, presented: string | undefined): boolean;
  /**
   * Starts a password reset. Always resolves, whether or not the address has an account, so the
   * caller cannot learn which addresses are registered (ADR-066 §2.4).
   */
  requestPasswordReset(email: string, ctx: RequestContext): Promise<void>;
  /** Finishes a reset. An expired, unknown or already-used token is `reset_link_invalid`. */
  resetPassword(token: string, password: string, ctx: RequestContext): Promise<void>;
  /** Sends (or resends) a verification link to the signed-in user's address. */
  sendVerificationEmail(ctx: RequestContext): Promise<void>;
  /** Confirms an address. An expired or already-used token is `verification_link_invalid`. */
  verifyEmail(token: string, ctx: RequestContext): Promise<void>;
  /** Ends every other session for the signed-in user; the current one survives. */
  revokeOtherSessions(ctx: RequestContext): Promise<void>;
  /** Whether this deployment can actually send mail, for the readiness endpoint. */
  emailReadiness(): EmailReadiness;
  /** Whether two-factor is on for the signed-in account. */
  twoFactorStatus(ctx: RequestContext): Promise<{ enabled: boolean }>;
  /**
   * Step one of enrolment: proves the password, then returns the `otpauth://` URI to scan and
   * the recovery codes to keep. The codes are shown once; after this only their hashes exist.
   * Two-factor is not on yet — a code has to be verified first, or a mistyped secret would lock
   * the account out.
   */
  startTwoFactorEnrolment(
    password: string | undefined,
    ctx: RequestContext,
  ): Promise<{ totpUri: string; backupCodes: readonly string[] }>;
  /** Step two: a real code from the authenticator turns it on. */
  confirmTwoFactorEnrolment(code: string, ctx: RequestContext): Promise<AuthResult<void>>;
  /** Turns it off. Needs the password again, because this weakens the account. */
  disableTwoFactor(password: string | undefined, ctx: RequestContext): Promise<AuthResult<void>>;
  /** Answers a sign-in challenge with a TOTP code. */
  verifyTwoFactorCode(code: string, ctx: RequestContext): Promise<AuthResult<void>>;
  /**
   * ADR-103 §5: checks a TOTP code for the signed-in session and records, against this session
   * only, that it was entered at `now`. Five wrong codes per person per fifteen minutes, then
   * `rate_limited`: better-auth counts wrong codes only during sign-in, not from a live session.
   */
  confirmStepUp(code: string, ctx: RequestContext, now: Date): Promise<void>;
  /** When this session last entered a step-up code, if it did within the last STEP_UP_SECONDS. */
  steppedUpAt(sessionId: string): Promise<Date | undefined>;
  /** Answers a sign-in challenge with a recovery code, which is then spent. */
  verifyTwoFactorBackupCode(code: string, ctx: RequestContext): Promise<AuthResult<void>>;
  /** Which OAuth providers have credentials. Empty when none are configured. */
  configuredProviders(): readonly SocialProvider[];
  /**
   * Begins an OAuth sign-in and returns the provider's authorization URL for the browser to
   * follow. better-auth owns the state and PKCE values behind it, and keeps its half of them in a
   * short-lived cookie, so the caller must send `setCookie` with the URL. Without it the callback
   * has nothing to compare the provider's `state` against and refuses the sign-in.
   */
  startSocialSignIn(provider: SocialProvider, ctx: RequestContext): Promise<AuthResult<{ url: string }>>;
  /**
   * Hands one OAuth callback to better-auth and returns its raw answer, normally a redirect that
   * also sets the session cookie. Only the callback path reaches this.
   */
  handleOAuthCallback(request: Request): Promise<Response>;
}

export interface AuthOptions {
  db: Database;
  redis: Redis;
  /** `AUTH_SECRET`: signs session cookies and CSRF tokens. */
  secret: string;
  /** `API_PUBLIC_URL`. */
  baseUrl: string;
  /** `STUDIO_ORIGIN`: the only origin allowed to use cookies. */
  studioOrigin: string;
  /** OAuth credentials, per provider. A provider with none is not registered at all. */
  social?: SocialProviderConfig;
  /** `limits.signInFailuresPerMinute`. */
  signInFailuresPerMinute: number;
  /**
   * Sends verification and password-reset mail. A deployment without a provider passes an
   * unconfigured service, and those two flows then fail with `email_not_configured` instead of
   * appearing to work (ADR-066 WP4).
   */
  email: EmailService;
  /**
   * Called when a message could not be handed to the transport.
   *
   * A password reset must answer the same way for a registered and an unregistered address, so the
   * caller is never told anything went wrong. That silence is right for the response and wrong for
   * the operator: a misconfigured transport then looks exactly like a delivered message, and the
   * person waiting for mail that will never arrive has nothing to report. This is how the failure
   * reaches the log without reaching the caller. It is given a code and a transport, never an
   * address, a token or a link.
   */
  onEmailFailure?: (event: { flow: "password_reset" | "verification"; code: string; transport: string }) => void;
  /**
   * Who may create an account from the public site.
   *
   * "open" is the default and the product rule as revised on 2026-12-11: Take a Demo offers
   * Google and an email and password, because requiring a Google account turns away anyone who
   * has not got one. The safety is the verification behind it, not the narrowness of the door —
   * an unconfirmed address cannot own a workspace or hold a trial.
   *
   * "google-only" closes the password path. It still refuses **registration** only: sign-in,
   * reset, sessions, two-factor and the gate are untouched, so existing accounts keep working.
   */
  publicRegistration?: "open" | "google-only";
  /** The clock for the recent-sign-in check; real time by default, a fake one in tests. */
  now?: () => number;
}

/**
 * The providers this release supports.
 *
 * Google only (ADR-078 §9). Apple was ruled out of scope in the ADR-066 revision of
 * 2026-11-30, and GitHub was removed on 2026-12-10: its client secret had been exposed, it was
 * never given credentials in production, and a second provider is a second thing to keep secure
 * for no product gain.
 *
 * Removing it from this list is what makes its routes unreachable, because `isSocialProvider`
 * gates them. It deliberately does **not** touch the `accounts` table: a row whose provider is
 * github is left exactly where it is, so nobody loses an account or a workspace. Such a person
 * signs in with their password, or links Google to the same verified address.
 */
export const SOCIAL_PROVIDERS = ["google"] as const;
export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number];

export interface SocialProviderCredentials {
  clientId: string;
  clientSecret: string;
}

/** Credentials per provider. A provider with none is simply not registered. */
export type SocialProviderConfig = Partial<Record<SocialProvider, SocialProviderCredentials>>;

export function isSocialProvider(value: unknown): value is SocialProvider {
  return typeof value === "string" && (SOCIAL_PROVIDERS as readonly string[]).includes(value);
}

/**
 * The callback better-auth sends the provider to, and the path this api serves for it. Both come
 * from one function so the registered redirect URI and the mounted route can never disagree.
 */
export function callbackPath(provider: SocialProvider): string {
  return `/v1/auth/callback/${provider}`;
}

export function callbackUrl(apiPublicUrl: string, provider: SocialProvider): string {
  return new URL(callbackPath(provider), apiPublicUrl).toString();
}

/** How long a verification or reset link stays usable. One hour, and each link works once. */
const LINK_TTL_SECONDS = 3600;

/**
 * Rewrites better-auth's own link to point at the Studio.
 *
 * better-auth builds `{baseURL}/reset-password/{token}` against its router, and this application
 * never mounts that router: `auth.api.*` is called directly so the public surface stays the
 * hand-written one. The person must land on a Studio page that collects the new password, so the
 * token is lifted out and re-attached to a Studio route, which then calls our own endpoint.
 *
 * Throws rather than guessing if the token cannot be found, because a reset email with no usable
 * token is worse than no email: the person would ask for another and get the same thing.
 */
export function studioLink(studioOrigin: string, path: string, generated: string): string {
  const parsed = new URL(generated);
  const fromQuery = parsed.searchParams.get("token");
  const fromPath = parsed.pathname.split("/").filter(Boolean).at(-1);
  const token = fromQuery ?? fromPath;
  if (token === undefined || token === "" || token === "reset-password" || token === "verify-email") {
    throw new Error("Could not find the token in the generated link.");
  }
  const link = new URL(path, studioOrigin);
  link.searchParams.set("token", token);
  return link.toString();
}

const SESSION_DAYS = 7;
const DAY_SECONDS = 86_400;
const ID_PREFIX = { user: "usr", session: "ses", account: "acc", verification: "vrf", twoFactor: "tfa" } as const;

/**
 * Two-factor failures, narrowed. A wrong password and a wrong code are different problems and get
 * different codes, but neither message says anything the caller did not already supply.
 */
/** How recent a Google sign-in must be to stand in for a password when changing two-factor. */
export const RECENT_SIGN_IN_MS = 10 * 60_000;

/**
 * Failed sign-ins one network address may make in ten minutes, across every account (F-03). It
 * stops one password being tried on many accounts from one place; people who sign in successfully
 * from a shared office address do not count against it.
 */
export const SIGN_IN_FAILURES_PER_ADDRESS = 30;

/** Wrong sign-in codes (TOTP or recovery) an account may get in an hour before it is locked (F-01). */
export const SIGN_IN_CODE_FAILURES_PER_HOUR = 10;
/** better-auth's two-factor challenge cookie ends with this name, after our cookie prefix. */
const TWO_FACTOR_COOKIE = "two_factor";
/** better-auth's default life for a challenge (`twoFactorCookieMaxAge`, 600 s in 1.7.23). */
const CHALLENGE_SECONDS = 600;

/** The code the session hook throws for a suspended person, mapped to `account_suspended`. */
const SUSPENDED = "ACCOUNT_SUSPENDED";
const suspended = () => new AppError("account_suspended", { contactEmail: BRAND.contactEmail });

function mapTwoFactorError(e: unknown): AppError {
  if (e instanceof AppError) return e;
  if (e instanceof APIError && (e.body as { code?: unknown } | undefined)?.code === SUSPENDED) return suspended();
  const message = e instanceof APIError ? String(e.body?.message ?? e.message) : "";
  if (/password/i.test(message)) return new AppError("invalid_credentials");
  return new AppError("two_factor_failed");
}

/** How long a step-up code is good for, in this session (ADR-103 §5). */
export const STEP_UP_SECONDS = 5 * 60;

export function createAuthService(options: AuthOptions): AuthService {
  /* Per account (the email as typed, normalised) and per address; both count before the check (F-03). */
  const limiter = createAttemptLimiter(options.redis, {
    prefix: "sign-in-failures",
    max: options.signInFailuresPerMinute,
    windowSeconds: 60,
  });
  const addressLimiter = createAttemptLimiter(options.redis, {
    prefix: "sign-in-address-failures",
    max: SIGN_IN_FAILURES_PER_ADDRESS,
    windowSeconds: 600,
  });
  /*
   * Three verification links an hour per account. Enough for a link that landed in spam or was
   * opened on the wrong device, and not enough to use the resend button as a way of sending mail
   * from our domain to an address someone else owns.
   */
  const verificationLimiter = createActionLimiter(options.redis, {
    prefix: "verification-sends",
    max: 3,
    windowSeconds: 3600,
  });
  /* A six-digit code has a million values; five guesses per fifteen minutes keeps that out of reach. */
  const stepUpFailures = createActionLimiter(options.redis, {
    prefix: "step-up-failures",
    max: 5,
    windowSeconds: 900,
  });
  /** Keyed by a hash of the session id, so Redis never holds a value that names a session. */
  const stepUpKey = (sessionId: string) => `auth:step-up:${createHash("sha256").update(sessionId).digest("hex")}`;
  /*
   * Wrong codes at sign-in, per account (security finding F-01). better-auth stops a challenge
   * after five tries, but a correct password opens a new challenge each time, so a stolen password
   * alone would let someone walk the codes. Ten an hour, whichever challenge they come through,
   * keeps a six-digit code out of reach. TOTP and recovery codes share the count.
   */
  const signInCodeFailures = createActionLimiter(options.redis, {
    prefix: "sign-in-2fa-failures",
    max: SIGN_IN_CODE_FAILURES_PER_HOUR,
    windowSeconds: 3600,
  });
  const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
  /** The account a sign-in is for: the email as typed, normalised, as the password limiter keys it. */
  const accountKey = (email: string) => sha256(email.trim().toLowerCase());
  /** Which account a half-finished sign-in belongs to; both sides hashed, so Redis names neither. */
  const challengeKey = (challenge: string) => `auth:2fa-challenge:${sha256(challenge)}`;
  /** The value of better-auth's two-factor challenge cookie in this request, if it carries one. */
  const challengeCookie = (header: string | null): string | undefined => {
    for (const part of (header ?? "").split(";")) {
      const eq = part.indexOf("=");
      if (eq > 0 && part.slice(0, eq).trim().endsWith(TWO_FACTOR_COOKIE)) return part.slice(eq + 1).trim() || undefined;
    }
    return undefined;
  };
  /** Remembers which account the challenge in these `Set-Cookie` values belongs to. */
  const rememberChallenge = async (setCookie: string[], email: string) => {
    const challenge = challengeCookie(setCookie.map((c) => c.split(";")[0] ?? "").join(";"));
    if (challenge !== undefined)
      await options.redis.set(challengeKey(challenge), accountKey(email), "EX", CHALLENGE_SECONDS);
  };
  /**
   * Answers a sign-in challenge with the per-account cap around it. A request with no challenge
   * cookie (an existing session using a recovery code) is not a sign-in, so it goes straight through.
   */
  const capped = async <T>(ctx: RequestContext, attempt: () => Promise<T>): Promise<T> => {
    const challenge = challengeCookie(ctx.headers.get("cookie"));
    const account = challenge === undefined ? null : await options.redis.get(challengeKey(challenge));
    if (account === null) return attempt();
    await signInCodeFailures.check(account);
    try {
      return await attempt();
    } catch (e) {
      if (e instanceof AppError && e.code === "two_factor_failed") await signInCodeFailures.record(account);
      throw e;
    }
  };

  /**
   * Sends, and reports a failure before rethrowing.
   *
   * better-auth calls these senders after it has already answered the caller, and swallows
   * whatever they throw, so a failure here reaches nobody by default: an unconfigured or broken
   * transport is indistinguishable from a delivered message, including to the operator. Reporting
   * at the send itself covers every flow, rather than at each caller, most of which never see the
   * error. The event carries a code and a transport only — never the address, token or link.
   */
  /*
   * The approved mark, served by the Studio over https. An email cannot read a local file and must
   * not try: a broken image in an account email looks like a forgery. Derived from the Studio
   * origin rather than hard-coded, so it follows the deployment instead of naming a host.
   */
  const logoUrl = new URL("/brand/wakeelk-mark-160.png", options.studioOrigin).toString();

  const sendOrReport = async (flow: "password_reset" | "verification", message: EmailMessage): Promise<void> => {
    try {
      await options.email.send(message);
    } catch (e) {
      options.onEmailFailure?.({
        flow,
        code: e instanceof AppError ? e.code : "email_send_failed",
        transport: options.email.readiness().transport,
      });
      throw e;
    }
  };

  const auth = betterAuth({
    appName: "wakeel",
    // better-auth's own router lives under this prefix, and exactly one of its paths is
    // mounted: the OAuth callback. Every other /v1/auth route is this package's own.
    basePath: "/v1/auth",
    baseURL: options.baseUrl,
    secret: options.secret,
    database: drizzleAdapter(options.db.platform, {
      provider: "pg",
      schema: { users, sessions, accounts, verifications, twoFactors },
      usePlural: true,
      transaction: true,
    }),
    user: {
      additionalFields: {
        locale: { type: "string", required: false, defaultValue: "en", input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: LINK_TTL_SECONDS,
      /**
       * better-auth builds the link and answers the caller identically whether or not the address
       * exists, so this never reveals whether an account is there. The reply is already sent by
       * the time we get here.
       */
      sendResetPassword: async ({ user, url }) => {
        await sendOrReport(
          "password_reset",
          passwordResetEmail({
            to: user.email,
            name: user.name,
            url: studioLink(options.studioOrigin, "/reset-password", url),
            locale: emailLocale((user as { locale?: string }).locale),
            logoUrl,
          }),
        );
      },
      /**
       * Every live session for that account is deleted, so one stolen before the reset cannot
       * outlive the password it was taken with. better-auth does not do this itself, and there is
       * no session on this request to act through — a reset happens while signed out — so the rows
       * go directly. Sessions are platform-level, not workspace-scoped, so no tenant context
       * applies.
       */
      onPasswordReset: async ({ user }) => {
        await deleteSessionsForUser(options.db.platform, user.id);
      },
    },
    emailVerification: {
      expiresIn: LINK_TTL_SECONDS,
      autoSignInAfterVerification: false,
      /*
       * Registration sends the link. This defaults to false, which is why no verification mail was
       * ever generated: every account in the database was unverified, not because anyone declined
       * but because nothing was sent to decline. The address is the only way back into an account
       * whose password is forgotten, so confirming it is part of creating one, not an afterthought.
       */
      sendOnSignUp: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendOrReport(
          "verification",
          verificationEmail({
            to: user.email,
            name: user.name,
            url: studioLink(options.studioOrigin, "/verify-email", url),
            locale: emailLocale((user as { locale?: string }).locale),
            logoUrl,
          }),
        );
      },
    },
    /**
     * Only providers that actually have credentials are registered, so a half-configured
     * deployment offers nothing rather than a button that fails at the provider.
     */
    socialProviders: Object.fromEntries(
      SOCIAL_PROVIDERS.filter((name) => options.social?.[name] !== undefined).map((name) => [
        name,
        {
          clientId: options.social?.[name]?.clientId ?? "",
          clientSecret: options.social?.[name]?.clientSecret ?? "",
          // Pinned rather than inferred, so the value registered in the provider console and the
          // route this api serves are the same string.
          redirectURI: callbackUrl(options.baseUrl, name),
        },
      ]),
    ),
    account: {
      /**
       * Linking policy (ADR-066 §4). An email address from a provider is a claim, not proof, so
       * none of these providers is trusted to bypass the checks:
       *  - trustedProviders [] keeps the provider's own email_verified the deciding factor.
       *  - allowDifferentEmails false refuses to attach an identity to a different address.
       *  - requireLocalEmailVerified true means an unverified local account cannot be taken over
       *    by signing in with a provider that merely claims the same address.
       */
      accountLinking: {
        enabled: true,
        trustedProviders: [],
        allowDifferentEmails: false,
        requireLocalEmailVerified: true,
      },
    },
    session: { expiresIn: SESSION_DAYS * DAY_SECONDS, updateAge: DAY_SECONDS },
    /**
     * ADR-098 §5: a suspended person gets no session, by any route — password, Google, or the
     * second step of two-factor — because every one of them ends by creating a session row here.
     * A new session is also recorded as the last sign-in, since sessions are deleted on sign-out
     * and cannot answer "when did they last sign in" afterwards.
     */
    databaseHooks: {
      session: {
        create: {
          async before(session) {
            if (await isUserSuspended(options.db.platform, session.userId)) {
              throw APIError.from("FORBIDDEN", { message: "This account is suspended", code: SUSPENDED });
            }
          },
          async after(session) {
            await recordSignIn(options.db.platform, session.userId, new Date(options.now?.() ?? Date.now()));
          },
        },
      },
    },
    trustedOrigins: [options.studioOrigin],
    // Our own limiter (Redis, shared by replicas); better-auth's is in-memory per process.
    rateLimit: { enabled: false },
    advanced: {
      useSecureCookies: true,
      cookiePrefix: "wakeel",
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
      database: {
        generateId: ({ model }) => {
          const prefix = ID_PREFIX[model as keyof typeof ID_PREFIX];
          if (prefix === undefined) throw new Error(`No id prefix for better-auth model ${model}`);
          return newId(prefix);
        },
      },
    },
    plugins: [
      /**
       * TOTP and backup codes (ADR-066 §D). The plugin owns the shared secret, the time window,
       * the code comparison and the hashing of recovery codes; none of that is written here.
       *
       * `skipVerificationOnEnable` stays false, so enrolment only completes once the person has
       * produced a real code from their authenticator. Turning it on would let someone enable
       * two-factor with a secret they never successfully scanned and lock themselves out.
       */
      twoFactor({
        issuer: "Wakeelk",
        skipVerificationOnEnable: false,
        /*
         * Accounts made with Google have no password to ask for again. better-auth still demands
         * the password of any account that has one; for the others, `proveIdentity` requires a
         * sign-in from the last few minutes instead, so an old borrowed session cannot do it.
         */
        allowPasswordless: true,
        totpOptions: { digits: 6, period: 30 },
        backupCodeOptions: { amount: 10, length: 10 },
      }),
    ],
    telemetry: { enabled: false },
    logger: { disabled: true },
  });

  /**
   * Changing two-factor needs proof that the person, not a borrowed session, is asking: their
   * password, or for an account without one (Google only) a sign-in within RECENT_SIGN_IN_MS.
   * An account with a password must still give it; better-auth checks it, this only refuses early.
   */
  async function proveIdentity(password: string | undefined, ctx: RequestContext): Promise<void> {
    const current = await auth.api.getSession({ headers: forward(ctx) });
    if (!current) throw new AppError("unauthenticated");
    if (password !== undefined) return;
    if (await hasPassword(options.db.platform, current.user.id)) throw new AppError("invalid_credentials");
    const signedInAt = new Date(current.session.createdAt).getTime();
    if ((options.now?.() ?? Date.now()) - signedInAt > RECENT_SIGN_IN_MS) throw new AppError("recent_sign_in_required");
  }

  /** Only the headers better-auth needs, with the client address we resolved. */
  const forward = (ctx: RequestContext): Headers => {
    const headers = new Headers();
    for (const name of ["cookie", "user-agent", "origin"]) {
      const value = ctx.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    headers.set("x-forwarded-for", ctx.ip);
    return headers;
  };

  /** A date from the adapter, which may hand back a Date or a string. */
  const readDate = (value: unknown): Date => {
    const at = value instanceof Date ? value : new Date(String(value));
    return Number.isNaN(at.getTime()) ? new Date(0) : at;
  };

  const view = (user: Record<string, unknown>, session: { id: string; token: string; expiresAt: Date }) => ({
    user: {
      id: String(user["id"]),
      email: String(user["email"]),
      name: String(user["name"]),
      emailVerified: Boolean(user["emailVerified"]),
      locale: typeof user["locale"] === "string" ? user["locale"] : "en",
    },
    sessionId: session.id,
    expiresAt: new Date(session.expiresAt),
    csrfToken: csrfTokenFor(options.secret, session.token),
    // better-auth carries the row's createdAt; an unreadable one is treated as old, which fails
    // towards letting an existing user through rather than locking one out.
    userCreatedAt: readDate(user["createdAt"]),
  });

  /** Reads the session that a sign-up or sign-in response cookie just created. */
  const sessionFromCookies = async (setCookie: string[], ctx: RequestContext): Promise<SessionView> => {
    const cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
    const headers = forward(ctx);
    headers.set("cookie", cookie);
    const found = await auth.api.getSession({ headers });
    if (!found) throw new Error("better-auth did not create a session");
    return view(found.user, found.session);
  };

  return {
    async signUp(input, ctx) {
      // Before anything is validated or written: a closed door is not a field error, and the
      // caller must not learn from it whether the address was already taken.
      if ((options.publicRegistration ?? "open") === "google-only") {
        throw new AppError("registration_closed");
      }
      try {
        const { headers } = await auth.api.signUpEmail({
          body: { name: input.name, email: input.email, password: input.password },
          headers: forward(ctx),
          returnHeaders: true,
        });
        const setCookie = headers.getSetCookie();
        return { value: await sessionFromCookies(setCookie, ctx), setCookie };
      } catch (e) {
        throw mapError(e);
      }
    },

    async signIn(input, ctx) {
      const address = ctx.ip?.trim() || undefined;
      if (address !== undefined) await addressLimiter.reserve(address);
      try {
        await limiter.reserve(input.email);
      } catch (e) {
        if (address !== undefined) await addressLimiter.release(address);
        throw e;
      }
      try {
        const { headers, response } = await auth.api.signInEmail({
          // `rememberMe: false` makes better-auth issue a browser-session cookie with no Expires,
          // so closing the browser ends it. The row's own expiry is unchanged either way.
          body: { email: input.email, password: input.password, rememberMe: input.rememberMe },
          headers: forward(ctx),
          returnHeaders: true,
        });
        await limiter.succeeded(input.email, true);
        if (address !== undefined) await addressLimiter.succeeded(address, false);
        const setCookie = headers.getSetCookie();
        // The password was right either way, so the failure limiter is already reset above.
        if ((response as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect === true) {
          // A locked account gets no new challenge, so it cannot be used for more guesses.
          await signInCodeFailures.check(accountKey(input.email));
          await rememberChallenge(setCookie, input.email);
          return { value: { kind: "two_factor" }, setCookie };
        }
        return { value: { kind: "session", session: await sessionFromCookies(setCookie, ctx) }, setCookie };
      } catch (e) {
        const mapped = mapError(e);
        // Only a wrong password stays counted; any other refusal gives its attempts back.
        if (!(mapped instanceof AppError && mapped.code === "invalid_credentials")) {
          await limiter.release(input.email);
          if (address !== undefined) await addressLimiter.release(address);
        }
        throw mapped;
      }
    },

    async requestPasswordReset(email, ctx) {
      // better-auth answers identically for a known and an unknown address, and sends the mail in
      // the background. Any failure below is swallowed for the same reason: a caller must not be
      // able to tell a registered address from an unregistered one by timing or by an error.
      try {
        await auth.api.requestPasswordReset({
          body: { email, redirectTo: options.studioOrigin },
          headers: forward(ctx),
        });
      } catch {
        // Silent to the caller, on purpose: a different answer, or a slower one, would tell an
        // attacker which addresses are registered. The operator is not left in the dark — the
        // send itself reports through onEmailFailure before it rethrows.
      }
    },

    async resetPassword(token, password, ctx) {
      try {
        await auth.api.resetPassword({ body: { token, newPassword: password }, headers: forward(ctx) });
      } catch (e) {
        const mapped = mapError(e);
        if (mapped instanceof AppError && mapped.code === "validation_failed") throw mapped;
        throw new AppError("reset_link_invalid");
      }
    },

    async sendVerificationEmail(ctx) {
      const { value: session } = await this.getSession(ctx);
      if (!session) throw new AppError("unauthenticated");
      // Counted before the send, so a provider that is slow or failing cannot be hammered either.
      await verificationLimiter.check(session.user.id);
      await verificationLimiter.record(session.user.id);
      await auth.api.sendVerificationEmail({
        body: { email: session.user.email, callbackURL: options.studioOrigin },
        headers: forward(ctx),
      });
    },

    async verifyEmail(token, ctx) {
      /*
       * One use per link.
       *
       * The token stays valid for its whole hour otherwise, and a second use answered 204 as
       * cheerfully as the first. Re-confirming an address that is already confirmed grants nothing
       * by itself, but a link that keeps working is one that can be replayed from a forwarded
       * message, a shared inbox, a browser history or a screen someone was looking over — and one
       * of these links has already been exposed once. Spending it closes that.
       *
       * The record is kept for exactly as long as the token could have lived, in Redis so every
       * replica sees it, and under a hash so the token itself is never stored.
       */
      const spent = `auth:verification-spent:${createHash("sha256").update(token).digest("hex")}`;
      if ((await options.redis.exists(spent)) === 1) throw new AppError("verification_link_invalid");
      try {
        await auth.api.verifyEmail({ query: { token }, headers: forward(ctx) });
      } catch {
        throw new AppError("verification_link_invalid");
      }
      await options.redis.set(spent, "1", "EX", LINK_TTL_SECONDS);
    },

    async revokeOtherSessions(ctx) {
      const { value: session } = await this.getSession(ctx);
      if (!session) throw new AppError("unauthenticated");
      await auth.api.revokeOtherSessions({ headers: forward(ctx) });
    },

    emailReadiness: () => options.email.readiness(),

    async twoFactorStatus(ctx) {
      const { value: session } = await this.getSession(ctx);
      if (!session) throw new AppError("unauthenticated");
      return { enabled: await hasTwoFactor(options.db.platform, session.user.id) };
    },

    async startTwoFactorEnrolment(password, ctx) {
      try {
        await proveIdentity(password, ctx);
        const result = await auth.api.enableTwoFactor({
          body: password === undefined ? {} : { password },
          headers: forward(ctx),
        });
        const { totpURI, backupCodes } = result as { totpURI?: string; backupCodes?: string[] };
        if (totpURI === undefined || backupCodes === undefined) throw new AppError("two_factor_failed");
        return { totpUri: totpURI, backupCodes };
      } catch (e) {
        throw mapTwoFactorError(e);
      }
    },

    async confirmTwoFactorEnrolment(code, ctx) {
      try {
        // Verifying rotates the session, so the caller must be given the new cookie or its next
        // request arrives with a token that no longer exists.
        const { headers } = await auth.api.verifyTOTP({
          body: { code },
          headers: forward(ctx),
          returnHeaders: true,
        });
        return { value: undefined, setCookie: headers.getSetCookie() };
      } catch (e) {
        throw mapTwoFactorError(e);
      }
    },

    async disableTwoFactor(password, ctx) {
      try {
        await proveIdentity(password, ctx);
        // Disabling rotates the session too, for the same reason enabling does.
        const { headers } = await auth.api.disableTwoFactor({
          body: password === undefined ? {} : { password },
          headers: forward(ctx),
          returnHeaders: true,
        });
        return { value: undefined, setCookie: headers.getSetCookie() };
      } catch (e) {
        throw mapTwoFactorError(e);
      }
    },

    async confirmStepUp(code, ctx, now) {
      const { value: session } = await this.getSession(ctx);
      if (!session) throw new AppError("unauthenticated");
      await stepUpFailures.check(session.user.id);
      try {
        // For a session that already exists, better-auth checks the code and leaves the session
        // as it is (verify-two-factor.ts in 1.7.23): no rotation, so no cookie to hand back.
        await auth.api.verifyTOTP({ body: { code }, headers: forward(ctx) });
      } catch (e) {
        await stepUpFailures.record(session.user.id);
        throw mapTwoFactorError(e);
      }
      await options.redis.set(stepUpKey(session.sessionId), String(now.getTime()), "EX", STEP_UP_SECONDS);
    },

    async steppedUpAt(sessionId) {
      const at = await options.redis.get(stepUpKey(sessionId));
      return at === null ? undefined : new Date(Number(at));
    },

    async verifyTwoFactorCode(code, ctx) {
      return capped(ctx, async () => {
        try {
          const { headers } = await auth.api.verifyTOTP({
            body: { code },
            headers: forward(ctx),
            returnHeaders: true,
          });
          return { value: undefined, setCookie: headers.getSetCookie() };
        } catch (e) {
          throw mapTwoFactorError(e);
        }
      });
    },

    async verifyTwoFactorBackupCode(code, ctx) {
      return capped(ctx, async () => {
        try {
          const { headers } = await auth.api.verifyBackupCode({
            body: { code },
            headers: forward(ctx),
            returnHeaders: true,
          });
          return { value: undefined, setCookie: headers.getSetCookie() };
        } catch (e) {
          throw mapTwoFactorError(e);
        }
      });
    },

    configuredProviders: () => SOCIAL_PROVIDERS.filter((name) => options.social?.[name] !== undefined),

    async startSocialSignIn(provider, ctx) {
      if (options.social?.[provider] === undefined) throw new AppError("provider_not_configured");
      try {
        const { headers, response } = await auth.api.signInSocial({
          body: {
            provider,
            // Where the browser lands afterwards. Both are Studio pages, and better-auth only
            // accepts origins in trustedOrigins, so these cannot be redirected off-site.
            callbackURL: options.studioOrigin,
            errorCallbackURL: new URL("/sign-in", options.studioOrigin).toString(),
            disableRedirect: true,
          },
          headers: forward(ctx),
          returnHeaders: true,
        });
        const url = (response as { url?: string }).url;
        if (url === undefined) throw new AppError("provider_sign_in_failed");
        const setCookie = headers.getSetCookie();
        // The state and PKCE verifier live only in these cookies. Answering with the URL and
        // without them would hand the browser a sign-in that must fail at the callback.
        if (setCookie.length === 0) throw new AppError("provider_sign_in_failed");
        return { value: { url }, setCookie };
      } catch (e) {
        if (e instanceof AppError) throw e;
        throw new AppError("provider_sign_in_failed");
      }
    },

    handleOAuthCallback: (request) => auth.handler(request),

    async signOut(ctx) {
      try {
        const { headers } = await auth.api.signOut({ headers: forward(ctx), returnHeaders: true });
        return { value: undefined, setCookie: headers.getSetCookie() };
      } catch (e) {
        throw mapError(e);
      }
    },

    async getSession(ctx) {
      const { headers, response } = await auth.api.getSession({ headers: forward(ctx), returnHeaders: true });
      // ADR-098 §5: suspending deletes every session, so this is the second line: a session that
      // somehow survives (a cached cookie, a race with the delete) is not a session.
      const live = response && !(await isUserSuspended(options.db.platform, response.user.id)) ? response : null;
      return {
        value: live ? view(live.user, live.session) : undefined,
        setCookie: headers.getSetCookie(),
      };
    },

    verifyCsrf(session, presented) {
      return presented !== undefined && sameToken(session.csrfToken, presented);
    },
  };
}

function sameToken(expected: string, presented: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(presented);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** better-auth error codes we expect, mapped to the catalogue. Anything else is a bug: rethrown. */
function mapError(error: unknown): unknown {
  if (!(error instanceof APIError)) return error;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  switch (code) {
    case SUSPENDED:
      return suspended();
    case "INVALID_EMAIL_OR_PASSWORD":
      return new AppError("invalid_credentials", {}, { cause: error });
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return new AppError("email_taken", {}, { cause: error });
    case "PASSWORD_TOO_SHORT":
    case "PASSWORD_TOO_LONG":
      return new AppError(
        "validation_failed",
        {},
        { cause: error, errors: [{ path: "password", code: "too_short_or_long", message: "Use 8 to 128 characters" }] },
      );
    case "INVALID_EMAIL":
      return new AppError(
        "validation_failed",
        {},
        { cause: error, errors: [{ path: "email", code: "invalid_format", message: "Enter a valid email address" }] },
      );
    default:
      return error;
  }
}
