import { grantAdmin, sql } from "@wakeel/db";
import { expect } from "vitest";
import { asBrowser, type Browser, cookieHeader, PASSWORD, STUDIO, type Stack, signUp } from "./stack";
import { rotated, secretFrom, totp } from "./totp";

/** An administrator as a browser holds one, plus their authenticator. */
export interface Admin extends Browser {
  /** The TOTP secret their authenticator was enrolled with. */
  secret: string;
  /** Enters a fresh code at `/v1/admin/step-up` for this session (ADR-103 §5). */
  stepUp(): Promise<void>;
}

/** The session as it stands after `set-cookie`, with the CSRF token a browser would re-read. */
async function refreshed(stack: Stack, base: Browser, setCookie: unknown): Promise<Browser> {
  const cookie = rotated(setCookie, base.cookie);
  const session = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie } });
  expect(session.statusCode, session.body).toBe(200);
  return asBrowser(stack.app, { ...base, cookie, csrf: session.json().csrfToken as string });
}

function withAuthenticator(stack: Stack, browser: Browser, secret: string): Admin {
  return {
    ...browser,
    secret,
    async stepUp() {
      const res = await browser.send("POST", "/v1/admin/step-up", { code: totp(secret) });
      expect(res.statusCode, res.body).toBe(204);
    },
  };
}

/**
 * A signed-up person made a Back Office administrator with a built-in role: verified, enrolled in
 * two-factor through the real enrolment routes, and granted directly in the database (no route can
 * mint an administrator from nothing).
 *
 * Stepped up by default, so suites about something else can call destructive actions; the step-up
 * suite asks for `stepUp: false`.
 */
export async function adminWith(stack: Stack, roleKey: string, { stepUp = true } = {}): Promise<Admin> {
  const person = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${person.userId}`);

  const started = await person.send("POST", "/v1/auth/mfa/enrol", { password: PASSWORD });
  expect(started.statusCode, started.body).toBe(200);
  const secret = secretFrom((started.json() as { totpUri: string }).totpUri);
  const confirmed = await person.send("POST", "/v1/auth/mfa/confirm", { code: totp(secret) });
  expect(confirmed.statusCode, confirmed.body).toBe(204);
  // Confirming rotates the session, as it does in a browser.
  const browser = await refreshed(stack, person, confirmed.headers["set-cookie"]);

  await grantAdmin(stack.db.platform, { userId: browser.userId, roleKey, grantedBy: browser.userId });
  const admin = withAuthenticator(stack, browser, secret);
  if (stepUp) await admin.stepUp();
  return admin;
}

/** The same administrator signing in again elsewhere: password, then a code. A new session. */
export async function signInAgain(stack: Stack, admin: Admin): Promise<Admin> {
  const challenge = await stack.app.inject({
    method: "POST",
    url: "/v1/auth/sign-in",
    headers: { origin: STUDIO },
    payload: { email: admin.email, password: PASSWORD },
  });
  expect(challenge.json(), challenge.body).toEqual({ twoFactorRequired: true });
  const verified = await stack.app.inject({
    method: "POST",
    url: "/v1/auth/mfa/verify",
    headers: { origin: STUDIO, cookie: cookieHeader(challenge.headers["set-cookie"]) },
    payload: { code: totp(admin.secret) },
  });
  expect(verified.statusCode, verified.body).toBeLessThan(300);
  const browser = await refreshed(stack, { ...admin, cookie: "" }, verified.headers["set-cookie"]);
  return withAuthenticator(stack, browser, admin.secret);
}

/** A signed-up customer with a verified address and a workspace of their own. */
export async function customerWorkspace(stack: Stack): Promise<{ owner: Browser; workspaceId: string }> {
  const owner = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${owner.userId}`);
  const slug = `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const res = await owner.send("POST", "/v1/workspaces", { name: "Customer", slug });
  if (res.statusCode !== 201) throw new Error(`workspace: ${res.statusCode} ${res.body}`);
  return { owner, workspaceId: res.json().id as string };
}
