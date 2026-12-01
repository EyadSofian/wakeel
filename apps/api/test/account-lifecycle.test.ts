import { unconfiguredEmail } from "@wakeel/auth";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";

/**
 * The account lifecycle over HTTP (ADR-066 §2.3–2.5): verification, password reset, remember me
 * and session revocation, against a real Postgres and a real Redis.
 *
 * Mail goes to the in-process memory transport, so these are deterministic and nothing is
 * delivered. Real provider delivery is a separate gate and is not claimed here.
 */

const PASSWORD = "correct horse battery";

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

/** Pulls the one-time token out of whatever link the email carried. */
const tokenFrom = (text: string): string => {
  const match = /[?&]token=([^&\s"]+)/.exec(text);
  if (!match?.[1]) throw new Error(`no token in: ${text.slice(0, 200)}`);
  return decodeURIComponent(match[1]);
};

/** The in-process transport records what it was asked to send; this suite always uses it. */
const sentMail = (): readonly { to: string; subject: string; html: string; text: string }[] => {
  const recorded = stack.email.sent;
  if (recorded === undefined) throw new Error("this suite expects the in-process email transport");
  return recorded;
};

const post = (url: string, payload: Record<string, unknown>, headers: Record<string, string> = {}) =>
  stack.app.inject({ method: "POST", url, payload, headers: { origin: STUDIO, ...headers } });

describe("password reset", () => {
  test("sends a reset link that works once and ends every session", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const before = sentMail().length;

    const asked = await post("/v1/auth/password/forgot", { email: user.email });
    expect(asked.statusCode).toBe(202);

    const mail = sentMail().at(-1);
    expect(sentMail().length).toBe(before + 1);
    expect(mail?.to).toBe(user.email);
    expect(mail?.html).toContain(STUDIO);
    const token = tokenFrom(mail?.text ?? "");

    // The old session dies with the password it was created against.
    const stillIn = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(stillIn.statusCode).toBe(200);

    const reset = await post("/v1/auth/password/reset", { token, password: "a new long password" });
    expect(reset.statusCode).toBe(204);

    const after = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie: user.cookie } });
    expect(after.statusCode, "the pre-reset session must not survive").toBe(401);

    // The new password works and the old one does not.
    const good = await post("/v1/auth/sign-in", { email: user.email, password: "a new long password" });
    expect(good.statusCode).toBe(200);
    const old = await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD });
    expect(old.statusCode).toBe(401);
  });

  test("a reset token cannot be used twice", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    await post("/v1/auth/password/forgot", { email: user.email });
    const token = tokenFrom(sentMail().at(-1)?.text ?? "");

    expect((await post("/v1/auth/password/reset", { token, password: "first new password" })).statusCode).toBe(204);
    const replay = await post("/v1/auth/password/reset", { token, password: "second new password" });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().code).toBe("reset_link_invalid");
  });

  test.each([
    ["a made-up token", "not-a-real-token"],
    ["an empty-ish token", "x"],
  ])("%s is refused", async (_label, token) => {
    const res = await post("/v1/auth/password/reset", { token, password: "another long password" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("reset_link_invalid");
  });

  test("an unknown address gets the same answer and sends nothing", async () => {
    const before = sentMail().length;
    const res = await post("/v1/auth/password/forgot", { email: "nobody@example.test" });
    // Same status as a known address: the caller cannot tell the two apart.
    expect(res.statusCode).toBe(202);
    expect(sentMail().length, "no mail to an address with no account").toBe(before);
  });

  test("the reset link points at the Studio, not at the api", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    await post("/v1/auth/password/forgot", { email: user.email });
    const mail = sentMail().at(-1);
    expect(mail?.text).toContain(`${STUDIO}/reset-password?token=`);
    expect(mail?.text).not.toContain("api.wakeel.test");
  });

  test("it is refused from another origin", async () => {
    const res = await stack.app.inject({
      method: "POST",
      url: "/v1/auth/password/forgot",
      payload: { email: "someone@example.test" },
      headers: { origin: "https://evil.test" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("email verification", () => {
  test("sends a link, and the link verifies the address once", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const session = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(session.json().user.emailVerified).toBe(false);

    const sent = await post("/v1/auth/email/send-verification", {}, { cookie: user.cookie, "x-csrf-token": user.csrf });
    expect(sent.statusCode).toBe(202);
    const mail = sentMail().at(-1);
    expect(mail?.to).toBe(user.email);
    const token = tokenFrom(mail?.text ?? "");

    expect((await post("/v1/auth/email/verify", { token })).statusCode).toBe(204);

    const after = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(after.json().user.emailVerified).toBe(true);

    // Replay is idempotent, not rejected. Unlike a reset token, which better-auth stores and
    // consumes, a verification token is a signed JWT: it expires but is not spent. Replaying it
    // re-asserts a fact that is already true and grants nothing, so this is safe. A reset token
    // genuinely cannot be reused, which the test above proves.
    const replay = await post("/v1/auth/email/verify", { token });
    expect(replay.statusCode).toBe(204);
    const unchanged = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: user.cookie },
    });
    expect(unchanged.json().user.emailVerified).toBe(true);
  });

  test("a bad verification token is refused", async () => {
    const res = await post("/v1/auth/email/verify", { token: "nope" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("verification_link_invalid");
  });

  test("sending a verification needs a session", async () => {
    const res = await post("/v1/auth/email/send-verification", {});
    expect(res.statusCode).toBe(401);
  });

  test("sending a verification needs the CSRF token", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/email/send-verification", {}, { cookie: user.cookie });
    expect(res.statusCode).toBe(403);
  });
});

describe("remember me", () => {
  const cookieFor = (res: { headers: Record<string, unknown> }): string => {
    const raw = res.headers["set-cookie"];
    const all: string[] = Array.isArray(raw) ? (raw as string[]) : [String(raw ?? "")];
    const session = all.find((c) => c.includes("session_token"));
    if (session === undefined) throw new Error(`no session cookie in ${all.join(" | ")}`);
    return session;
  };

  test("unticked gives a cookie that dies with the browser", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    const cookie = cookieFor(res);
    expect(cookie.toLowerCase(), "a session cookie carries no Expires or Max-Age").not.toContain("max-age");
    expect(cookie.toLowerCase()).not.toContain("expires=");
  });

  test("ticked gives a cookie that outlives it", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD, rememberMe: true });
    expect(res.statusCode).toBe(200);
    const cookie = cookieFor(res);
    expect(cookie.toLowerCase()).toContain("max-age");
  });

  test("either way the cookie is HttpOnly, SameSite=Lax and Secure", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    for (const rememberMe of [false, true]) {
      const res = await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD, rememberMe });
      const cookie = cookieFor(res).toLowerCase();
      expect(cookie, `rememberMe=${rememberMe}`).toContain("httponly");
      expect(cookie).toContain("samesite=lax");
      expect(cookie).toContain("secure");
    }
  });
});

describe("session revocation", () => {
  test("signing out elsewhere keeps this browser and drops the others", async () => {
    const email = uniqueEmail();
    const first = await signUp(stack.app, email);

    // A second browser for the same account.
    const secondRes = await post("/v1/auth/sign-in", { email, password: PASSWORD, rememberMe: true });
    expect(secondRes.statusCode).toBe(200);
    const rawCookie = secondRes.headers["set-cookie"];
    const second = (Array.isArray(rawCookie) ? rawCookie : [rawCookie ?? ""]).map((c) => c.split(";")[0]).join("; ");
    const secondCsrf = secondRes.json().csrfToken as string;

    const revoked = await post("/v1/auth/sessions/revoke-others", {}, { cookie: second, "x-csrf-token": secondCsrf });
    expect(revoked.statusCode).toBe(204);

    const stillHere = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie: second } });
    expect(stillHere.statusCode, "the browser that asked stays signed in").toBe(200);

    const other = await stack.app.inject({
      method: "GET",
      url: "/v1/auth/session",
      headers: { cookie: first.cookie },
    });
    expect(other.statusCode, "the other browser is signed out").toBe(401);
  });

  test("revoking needs a session", async () => {
    expect((await post("/v1/auth/sessions/revoke-others", {})).statusCode).toBe(401);
  });
});

describe("no secret reaches the wire", () => {
  test("a reset email never contains the user's password", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    await post("/v1/auth/password/forgot", { email: user.email });
    const mail = sentMail().at(-1);
    expect(`${mail?.html} ${mail?.text}`).not.toContain(PASSWORD);
  });
});

/**
 * What happens when mail cannot be sent at all.
 *
 * A reset answers 202 for a registered and an unregistered address alike, which is right: a
 * different answer would let someone enumerate accounts. The cost is that a broken transport looks
 * exactly like a delivered message, and the person waiting has nothing to report. The response must
 * stay identical; the failure has to reach the operator instead.
 */
describe("when the email transport is not configured", () => {
  let broken: Stack;

  beforeAll(async () => {
    broken = await startStack({ email: unconfiguredEmail("RESEND_API_KEY is not set.") });
  }, 180_000);

  afterAll(async () => {
    await broken?.stop();
  });

  test("a reset still answers 202, and the reason is reported", async () => {
    const user = await signUp(broken.app, uniqueEmail());
    broken.emailFailures.length = 0;

    const asked = await broken.app.inject({
      method: "POST",
      url: "/v1/auth/password/forgot",
      headers: { origin: STUDIO },
      payload: { email: user.email },
    });

    expect(asked.statusCode, "the caller must not be able to tell").toBe(202);
    expect(broken.emailFailures, "but the operator must").toEqual([
      { flow: "password_reset", code: "email_not_configured", transport: "unconfigured" },
    ]);
  });

  test("the report carries no address, token or link", async () => {
    const user = await signUp(broken.app, uniqueEmail());
    broken.emailFailures.length = 0;
    await broken.app.inject({
      method: "POST",
      url: "/v1/auth/password/forgot",
      headers: { origin: STUDIO },
      payload: { email: user.email },
    });

    const reported = JSON.stringify(broken.emailFailures);
    expect(reported).not.toContain(user.email);
    expect(reported).not.toContain("token");
    expect(reported).not.toContain("http");
  });

  test("an unknown address is still indistinguishable from a known one", async () => {
    const unknown = await broken.app.inject({
      method: "POST",
      url: "/v1/auth/password/forgot",
      headers: { origin: STUDIO },
      payload: { email: uniqueEmail() },
    });
    expect(unknown.statusCode).toBe(202);
  });
});
