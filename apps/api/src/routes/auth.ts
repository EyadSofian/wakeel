import { type SessionView, SOCIAL_PROVIDERS } from "@wakeel/auth";
import {
  ForgotPasswordRequest,
  ResetPasswordRequest,
  SessionResponse,
  SignInRequest,
  SignUpRequest,
  StartTwoFactorRequest,
  TwoFactorCodeRequest,
  VerifyEmailRequest,
} from "@wakeel/contracts";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pathParams } from "../params";
import { requestContext, requireSession, requireStudioOrigin } from "../session";
import type { StudioDeps } from "../studio";

export type AuthRoutesOptions = Pick<StudioDeps, "auth" | "studioOrigin" | "apiPublicUrl">;

/** `:provider`: only a provider this build offers names a route (ADR-015). */
const ProviderParams = z.object({ provider: z.enum(SOCIAL_PROVIDERS) });

/** Fastify's header bag to the Headers a Request wants. */
const toHeaders = (raw: Record<string, string | string[] | undefined>): Headers => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    if (typeof value === "string") headers.set(name, value);
    else if (Array.isArray(value)) for (const v of value) headers.append(name, v);
  }
  return headers;
};

const toResponse = (s: SessionView): SessionResponse =>
  SessionResponse.parse({ user: s.user, expiresAt: s.expiresAt.toISOString(), csrfToken: s.csrfToken });

/** `/v1/auth/*`: sign up, sign in, sign out and the current session (task 1.2). */
export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions): Promise<void> {
  const { auth, studioOrigin, apiPublicUrl } = options;

  app.post("/v1/auth/sign-up", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = SignUpRequest.parse(request.body);
    const { value, setCookie } = await auth.signUp(body, requestContext(request));
    return reply.code(201).header("set-cookie", setCookie).send(toResponse(value));
  });

  app.post("/v1/auth/sign-in", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = SignInRequest.parse(request.body);
    const { value, setCookie } = await auth.signIn(body, requestContext(request));
    // With two-factor on there is no session yet, only a short-lived challenge cookie. Saying so
    // is not an information leak: the caller already proved the password to get here.
    if (value.kind === "two_factor") {
      return reply.code(200).header("set-cookie", setCookie).send({ twoFactorRequired: true });
    }
    return reply.code(200).header("set-cookie", setCookie).send(toResponse(value.session));
  });

  app.post("/v1/auth/sign-out", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const { setCookie } = await auth.signOut(requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  app.get("/v1/auth/session", async (request, reply) => {
    const session = await requireSession(auth, studioOrigin, request, reply);
    // A session response must never be cached by a browser or proxy.
    return reply.header("cache-control", "no-store").send(toResponse(session));
  });
  /** Whether two-factor is on for this account. */
  app.get("/v1/auth/mfa", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const status = await auth.twoFactorStatus(requestContext(request));
    return reply.header("cache-control", "no-store").send(status);
  });

  /**
   * Begins enrolment. The password is required again because turning two-factor on is a
   * security-sensitive change, and a borrowed open session should not be enough to do it.
   *
   * The response carries the only plaintext copy of the recovery codes there will ever be.
   */
  app.post("/v1/auth/mfa/enrol", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const body = StartTwoFactorRequest.parse(request.body);
    const result = await auth.startTwoFactorEnrolment(body.password, requestContext(request));
    return reply.code(200).header("cache-control", "no-store").send(result);
  });

  /** Finishes enrolment once a real code from the authenticator proves the secret was stored. */
  app.post("/v1/auth/mfa/confirm", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const body = TwoFactorCodeRequest.parse(request.body);
    const { setCookie } = await auth.confirmTwoFactorEnrolment(body.code, requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  /** Turns two-factor off. The password is required again, for the same reason as enrolling. */
  app.post("/v1/auth/mfa/disable", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    const body = StartTwoFactorRequest.parse(request.body);
    const { setCookie } = await auth.disableTwoFactor(body.password, requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  /**
   * Answers a sign-in challenge. No session yet, so this is origin-checked like sign-in: the
   * caller holds only the half-finished sign-in cookie better-auth issued.
   */
  app.post("/v1/auth/mfa/verify", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = TwoFactorCodeRequest.parse(request.body);
    const { setCookie } = await auth.verifyTwoFactorCode(body.code, requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  /** Answers a sign-in challenge with a recovery code, which is spent in the process. */
  app.post("/v1/auth/mfa/recover", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = TwoFactorCodeRequest.parse(request.body);
    const { setCookie } = await auth.verifyTwoFactorBackupCode(body.code, requestContext(request));
    return reply.code(204).header("set-cookie", setCookie).send();
  });

  /**
   * Which sign-in providers this deployment actually has credentials for. The Studio draws a
   * provider button only for what this returns, so a button is never shown that cannot work.
   */
  app.get("/v1/auth/providers", async (_request, reply) => {
    return reply.header("cache-control", "no-store").send({ providers: auth.configuredProviders() });
  });

  /**
   * Starts an OAuth sign-in and answers with the provider's authorization URL. The browser is not
   * redirected from here: the Studio follows the URL itself, so a failure is a normal problem
   * document rather than a redirect into an error page.
   *
   * The cookies go with the URL. They carry the `state` and the PKCE verifier that the callback
   * checks the provider's answer against, so dropping them turns every sign-in into
   * `state_mismatch`. The api and the Studio are served from the same site, so a `SameSite=Lax`
   * cookie set on this response is sent again when the provider redirects the browser back.
   */
  app.post("/v1/auth/social/:provider", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const { provider } = pathParams(ProviderParams, request, "provider_not_configured");
    const { value, setCookie } = await auth.startSocialSignIn(provider, requestContext(request));
    return reply.code(200).header("set-cookie", setCookie).send(value);
  });

  /**
   * The provider sends the browser back here. The request is handed to better-auth untouched: it
   * owns the state check, the PKCE verifier, the code exchange and the session cookie. This is the
   * only path of better-auth's router that is reachable, which is why its basePath can sit on
   * /v1/auth without exposing anything else.
   */
  app.get("/v1/auth/callback/:provider", async (request, reply) => {
    // Only a provider this build offers has a callback.
    pathParams(ProviderParams, request);

    const url = new URL(request.url, apiPublicUrl);
    const answer = await auth.handleOAuthCallback(
      new Request(url.toString(), { method: "GET", headers: toHeaders(request.headers) }),
    );

    for (const cookie of answer.headers.getSetCookie()) reply.header("set-cookie", cookie);
    const location = answer.headers.get("location");
    if (location !== null) return reply.code(answer.status === 200 ? 302 : answer.status).redirect(location);
    return reply
      .code(answer.status)
      .header("content-type", answer.headers.get("content-type") ?? "application/json")
      .send(await answer.text());
  });

  /**
   * Starts a password reset. Always 202, whether or not the address has an account: a different
   * answer here would turn this endpoint into a way to enumerate registered addresses.
   */
  app.post("/v1/auth/password/forgot", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = ForgotPasswordRequest.parse(request.body);
    await auth.requestPasswordReset(body.email, requestContext(request));
    return reply.code(202).send();
  });

  /** Finishes a reset. The token is single-use and expires in an hour. */
  app.post("/v1/auth/password/reset", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = ResetPasswordRequest.parse(request.body);
    await auth.resetPassword(body.token, body.password, requestContext(request));
    return reply.code(204).send();
  });

  /** Sends or resends the verification link for the signed-in account. */
  app.post("/v1/auth/email/send-verification", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    await auth.sendVerificationEmail(requestContext(request));
    return reply.code(202).send();
  });

  /** Confirms an address from the link. No session is needed: the token is the proof. */
  app.post("/v1/auth/email/verify", async (request, reply) => {
    requireStudioOrigin(request, studioOrigin);
    const body = VerifyEmailRequest.parse(request.body);
    await auth.verifyEmail(body.token, requestContext(request));
    return reply.code(204).send();
  });

  /** Signs the account out everywhere else; this browser stays signed in. */
  app.post("/v1/auth/sessions/revoke-others", async (request, reply) => {
    await requireSession(auth, studioOrigin, request, reply);
    await auth.revokeOtherSessions(requestContext(request));
    return reply.code(204).send();
  });
}
