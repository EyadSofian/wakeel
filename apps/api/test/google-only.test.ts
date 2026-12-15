import { sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PASSWORD, STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";

/**
 * Google-only public registration (ADR-078 §9).
 *
 * The product rule: a new public account is created with Google and nothing else. What must keep
 * working is everything that already exists — password sign-in for accounts that have one, the
 * email-verification gate with its 1 December cut-off, sessions, and two-factor. Closing
 * registration must not become closing the door on the customers already inside.
 */

let open: Stack;
let googleOnly: Stack;

beforeAll(async () => {
  // Two stacks, because this is a configuration difference and the point is to compare them.
  const google = { google: { clientId: "test-google-client-id", clientSecret: "test-google-client-secret" } };
  open = await startStack({ publicRegistration: "open", social: google });
  googleOnly = await startStack({ publicRegistration: "google-only", social: google });
});

afterAll(async () => {
  await open?.stop();
  await googleOnly?.stop();
});

describe("public registration is closed to passwords", () => {
  test("signing up with a password is refused, and says to use Google", async () => {
    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/sign-up",
      headers: { origin: STUDIO },
      payload: { name: "New Person", email: uniqueEmail(), password: PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("registration_closed");
    expect(res.json().fix).toMatch(/Google/);
  });

  test("no account is created by a refused registration", async () => {
    const email = uniqueEmail();
    await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/sign-up",
      headers: { origin: STUDIO },
      payload: { name: "New Person", email, password: PASSWORD },
    });
    const { rows } = await googleOnly.db.platform.execute(sql`select id from users where email = ${email}`);
    expect(rows).toHaveLength(0);
  });

  test("the refusal is not a validation error, so the form does not blame the fields", async () => {
    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/sign-up",
      headers: { origin: STUDIO },
      payload: { name: "A", email: uniqueEmail(), password: PASSWORD },
    });
    expect(res.json().code).not.toBe("validation_failed");
  });
});

describe("existing customers are unaffected", () => {
  test("an account that already has a password can still sign in", async () => {
    // Created while registration was open: exactly the position every current customer is in.
    const existing = await signUp(open.app);

    const res = await open.app.inject({
      method: "POST",
      url: "/v1/auth/sign-in",
      headers: { origin: STUDIO },
      payload: { email: existing.email, password: PASSWORD, rememberMe: false },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().user.email).toBe(existing.email);
  });

  /*
   * The same account, against a Google-only deployment: registration is closed but sign-in is not,
   * so the people already here keep their accounts. This is the regression that would hurt most.
   */
  test("password sign-in still works where registration is closed", async () => {
    const email = uniqueEmail();
    await googleOnly.seedPasswordUser(email, PASSWORD);

    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/sign-in",
      headers: { origin: STUDIO },
      payload: { email, password: PASSWORD, rememberMe: false },
    });
    expect(res.statusCode, res.body).toBe(200);
  });

  test("a password reset still works, so a locked-out customer is not stranded", async () => {
    const email = uniqueEmail();
    await googleOnly.seedPasswordUser(email, PASSWORD);
    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/password/forgot",
      headers: { origin: STUDIO },
      payload: { email },
    });
    expect(res.statusCode).toBe(202);
  });
});

describe("Google is the only provider offered", () => {
  test("providers lists google and not github", async () => {
    const res = await googleOnly.app.inject({ method: "GET", url: "/v1/auth/providers" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().providers).toContain("google");
    expect(res.json().providers).not.toContain("github");
  });

  /*
   * GitHub is gone from the provider set, so its routes cannot be reached even if someone has the
   * URL. `isSocialProvider` no longer accepts it, which is what makes both of these 404 rather
   * than attempting an OAuth flow with no credentials.
   */
  test("the github start and callback routes are not reachable", async () => {
    const start = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/social/github",
      headers: { origin: STUDIO, "content-type": "application/json" },
      payload: {},
    });
    expect([404, 400]).toContain(start.statusCode);

    const callback = await googleOnly.app.inject({ method: "GET", url: "/v1/auth/callback/github?code=x&state=y" });
    expect(callback.statusCode).toBe(404);
  });
});

describe("the Google flow keeps its protections", () => {
  test("starting Google sign-in sets a state cookie and returns a provider URL", async () => {
    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/social/google",
      headers: { origin: STUDIO, "content-type": "application/json" },
      payload: {},
    });
    expect(res.statusCode, res.body).toBe(200);

    const url = new URL(res.json().url as string);
    expect(url.host).toBe("accounts.google.com");
    expect(url.searchParams.get("client_id")).toBeTruthy();
    // State and PKCE are better-auth's; what is asserted here is that they are present and that
    // the cookies that verify them come back with the response.
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");

    const cookies = res.headers["set-cookie"];
    const raw = Array.isArray(cookies) ? cookies.join("; ") : String(cookies ?? "");
    expect(raw).toMatch(/state/i);
    expect(raw).toMatch(/HttpOnly/i);
    expect(raw).toMatch(/SameSite=Lax/i);
  });

  test("starting Google sign-in from another origin is refused", async () => {
    const res = await googleOnly.app.inject({
      method: "POST",
      url: "/v1/auth/social/google",
      headers: { origin: "https://evil.test", "content-type": "application/json" },
      payload: {},
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("csrf_failed");
  });

  test("a callback with no state is refused rather than signing anyone in", async () => {
    const res = await googleOnly.app.inject({ method: "GET", url: "/v1/auth/callback/google" });
    expect(res.statusCode).toBeGreaterThanOrEqual(300);
    const raw = res.headers["set-cookie"];
    const cookies = Array.isArray(raw) ? raw.join("; ") : String(raw ?? "");
    expect(cookies).not.toMatch(/wakeel\.session_token=[^;]+/);
  });
});

/*
 * The email-verification gate is deliberately not re-tested here.
 *
 * It needs a stack with the rule enforced, and spinning a third Postgres and Redis for one
 * assertion starved the rest of the suite — the full run failed in a different place each time.
 * `account-lifecycle.test.ts` already owns that rule end to end ("a new, unverified account
 * cannot create a workspace", "confirming the address opens it", and both sides of the
 * cut-off). What this file is responsible for is that closing registration did not disturb it,
 * and the password sign-in and reset tests above are what show that.
 */
