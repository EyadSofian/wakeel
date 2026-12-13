import { createHmac } from "node:crypto";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";

/**
 * Two-factor authentication over HTTP (ADR-066 §D), against a real Postgres.
 *
 * Codes are generated the way an authenticator app generates them — RFC 6238, HMAC-SHA1 over the
 * time counter, from the secret in the enrolment URI — so this exercises the real TOTP path rather
 * than a stub.
 */

const PASSWORD = "correct horse battery";

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

/** RFC 4648 base32, which is how a TOTP secret travels in an otpauth URI. */
function base32Decode(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of input.replace(/=+$/, "").toUpperCase()) {
    const index = alphabet.indexOf(ch);
    if (index < 0) continue;
    bits += index.toString(2).padStart(5, "0");
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238. `step` shifts the window, which is how the stale-code case is exercised. */
function totp(secret: string, step = 0, digits = 6, period = 30): string {
  const counter = Math.floor(Date.now() / 1000 / period) + step;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", base32Decode(secret)).update(buf).digest();
  const offset = (hmac[hmac.length - 1] as number) & 0x0f;
  const code =
    (((hmac[offset] as number) & 0x7f) << 24) |
    (((hmac[offset + 1] as number) & 0xff) << 16) |
    (((hmac[offset + 2] as number) & 0xff) << 8) |
    ((hmac[offset + 3] as number) & 0xff);
  return String(code % 10 ** digits).padStart(digits, "0");
}

const secretFrom = (uri: string): string => {
  const value = new URL(uri).searchParams.get("secret");
  if (value === null) throw new Error(`no secret in ${uri}`);
  return value;
};

/** A browser keeps whatever cookie the last answer set; these tests do the same. */
const rotated = (raw: unknown, fallback: string): string => {
  const all = Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : [];
  const session = all.find((v) => v.includes("session_token"));
  return session?.split(";")[0] ?? fallback;
};

interface Who {
  cookie: string;
  csrf: string;
}

const post = (url: string, payload: Record<string, unknown>, who?: Who) =>
  stack.app.inject({
    method: "POST",
    url,
    payload,
    headers: { origin: STUDIO, ...(who ? { cookie: who.cookie, "x-csrf-token": who.csrf } : {}) },
  });

const status = (who: Who) => stack.app.inject({ method: "GET", url: "/v1/auth/mfa", headers: { cookie: who.cookie } });

/** A fresh account with two-factor on, and its session cookie as it stands afterwards. */
async function enrol() {
  const user = await signUp(stack.app, uniqueEmail());
  const who: Who = { cookie: user.cookie, csrf: user.csrf };

  const started = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);
  expect(started.statusCode, started.body).toBe(200);
  const { totpUri, backupCodes } = started.json() as { totpUri: string; backupCodes: string[] };
  const secret = secretFrom(totpUri);

  const confirmed = await post("/v1/auth/mfa/confirm", { code: totp(secret) }, who);
  expect(confirmed.statusCode, confirmed.body).toBe(204);
  // Verifying rotates the session, so both the cookie and the CSRF token derived from it change.
  // A browser re-reads the session here; so does this.
  who.cookie = rotated(confirmed.headers["set-cookie"], who.cookie);
  const refreshed = await stack.app.inject({
    method: "GET",
    url: "/v1/auth/session",
    headers: { cookie: who.cookie },
  });
  expect(refreshed.statusCode, refreshed.body).toBe(200);
  who.csrf = refreshed.json().csrfToken as string;

  return { who, secret, backupCodes };
}

describe("an account without a password (Google only)", () => {
  /** A signed-up account made passwordless, as one created with Continue with Google is. */
  async function googleOnly() {
    const user = await signUp(stack.app, uniqueEmail());
    await superuserQuery(stack.pg.urls, "update accounts set password = null where user_id = $1", [user.userId]);
    return { user, who: { cookie: user.cookie, csrf: user.csrf } satisfies Who };
  }

  test("turns two-factor on without a password right after signing in", async () => {
    const { who } = await googleOnly();
    const started = await post("/v1/auth/mfa/enrol", {}, who);
    expect(started.statusCode, started.body).toBe(200);
    const { totpUri } = started.json() as { totpUri: string };
    const confirmed = await post("/v1/auth/mfa/confirm", { code: totp(secretFrom(totpUri)) }, who);
    expect(confirmed.statusCode, confirmed.body).toBe(204);
    who.cookie = rotated(confirmed.headers["set-cookie"], who.cookie);
    expect((await status(who)).json()).toEqual({ enabled: true });
  });

  test("an old session cannot do it: sign in again first", async () => {
    const { user, who } = await googleOnly();
    await superuserQuery(
      stack.pg.urls,
      "update sessions set created_at = now() - interval '20 minutes' where user_id = $1",
      [user.userId],
    );
    const res = await post("/v1/auth/mfa/enrol", {}, who);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("recent_sign_in_required");
    expect((await status(who)).json()).toEqual({ enabled: false });
  });

  test("an account that has a password must still give it", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/mfa/enrol", {}, { cookie: user.cookie, csrf: user.csrf });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("invalid_credentials");
  });
});

describe("enrolment", () => {
  test("is off until it is turned on", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await status(user);
    expect(res.statusCode).toBe(200);
    expect(res.json().enabled).toBe(false);
  });

  test("hands back a scannable URI and ten distinct recovery codes", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, user);
    expect(res.statusCode).toBe(200);
    const { totpUri, backupCodes } = res.json() as { totpUri: string; backupCodes: string[] };
    expect(totpUri.startsWith("otpauth://totp/")).toBe(true);
    expect(totpUri).toContain("Wakeelk");
    expect(secretFrom(totpUri).length).toBeGreaterThan(10);
    expect(backupCodes).toHaveLength(10);
    expect(new Set(backupCodes).size, "recovery codes must not repeat").toBe(10);
  });

  test("a real code from the authenticator completes it", async () => {
    const { who } = await enrol();
    expect((await status(who)).json().enabled).toBe(true);
  });

  /**
   * The window between starting enrolment and confirming it. Enrolment writes a `two_factors` row
   * straight away, so anything that reports on row existence will call two-factor on before a code
   * has ever been verified, while sign-in still takes the password alone. Found against the live
   * api: the status endpoint said enabled while a password by itself still opened a session.
   */
  describe("between starting and confirming enrolment", () => {
    test("status reports two-factor off, because it is not enforced yet", async () => {
      const user = await signUp(stack.app, uniqueEmail());
      const who: Who = { cookie: user.cookie, csrf: user.csrf };
      expect((await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who)).statusCode).toBe(200);

      expect((await status(who)).json().enabled, "an unconfirmed enrolment is not protection").toBe(false);
    });

    test("status and enforcement agree: a password alone still signs in", async () => {
      const user = await signUp(stack.app, uniqueEmail());
      const who: Who = { cookie: user.cookie, csrf: user.csrf };
      await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);

      // What a fresh browser gets. No challenge, because nothing has been verified.
      const signIn = await post("/v1/auth/sign-in", { email: user.email, password: PASSWORD });
      expect(signIn.statusCode, signIn.body).toBe(200);
      expect(signIn.json().twoFactorRequired).toBeUndefined();
      expect((await status(who)).json().enabled).toBe(false);
    });

    test("abandoning enrolment and starting again still ends up on", async () => {
      const user = await signUp(stack.app, uniqueEmail());
      const who: Who = { cookie: user.cookie, csrf: user.csrf };
      await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);

      const second = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);
      expect(second.statusCode, second.body).toBe(200);
      const secret = secretFrom((second.json() as { totpUri: string }).totpUri);
      const confirmed = await post("/v1/auth/mfa/confirm", { code: totp(secret) }, who);
      expect(confirmed.statusCode, confirmed.body).toBe(204);
      who.cookie = rotated(confirmed.headers["set-cookie"], who.cookie);
      expect((await status(who)).json().enabled).toBe(true);
    });
  });

  test("the wrong password does not start enrolment", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await post("/v1/auth/mfa/enrol", { password: "not the password" }, user);
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("invalid_credentials");
  });

  test("a wrong code does not complete it", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    await post("/v1/auth/mfa/enrol", { password: PASSWORD }, user);
    const res = await post("/v1/auth/mfa/confirm", { code: "000000" }, user);
    expect(res.statusCode).toBe(401);
  });

  test("enrolment needs a session", async () => {
    expect((await post("/v1/auth/mfa/enrol", { password: PASSWORD })).statusCode).toBe(401);
  });

  test("enrolment needs the CSRF token", async () => {
    const user = await signUp(stack.app, uniqueEmail());
    const res = await stack.app.inject({
      method: "POST",
      url: "/v1/auth/mfa/enrol",
      payload: { password: PASSWORD },
      headers: { origin: STUDIO, cookie: user.cookie },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("codes", () => {
  test("a code from a long-past window is refused", async () => {
    const { who, secret } = await enrol();
    const res = await post("/v1/auth/mfa/confirm", { code: totp(secret, -4) }, who);
    expect(res.statusCode).toBe(401);
  });

  test.each([
    ["too short", "123"],
    ["not digits", "abc!@#"],
    ["far too long", "1".repeat(64)],
  ])("a malformed code (%s) never reaches the verifier", async (_label, code) => {
    const { who } = await enrol();
    const res = await post("/v1/auth/mfa/confirm", { code }, who);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("validation_failed");
  });
});

describe("recovery codes", () => {
  test("one works once and is then spent", async () => {
    const { who, backupCodes } = await enrol();
    const code = backupCodes[0] as string;

    const first = await post("/v1/auth/mfa/recover", { code }, who);
    expect(first.statusCode, first.body).toBe(204);

    const replay = await post("/v1/auth/mfa/recover", { code }, who);
    expect(replay.statusCode, "a spent recovery code must not work again").toBe(401);
  });

  test("a made-up recovery code is refused", async () => {
    const { who } = await enrol();
    const res = await post("/v1/auth/mfa/recover", { code: "ZZZZZZZZZZ" }, who);
    expect(res.statusCode).toBe(401);
  });
});

describe("disabling", () => {
  test("needs the password", async () => {
    const { who } = await enrol();
    const wrong = await post("/v1/auth/mfa/disable", { password: "not the password" }, who);
    expect(wrong.statusCode).toBe(401);
    expect((await status(who)).json().enabled, "a failed disable must leave it on").toBe(true);
  });

  test("the right password turns it off", async () => {
    const { who } = await enrol();
    const res = await post("/v1/auth/mfa/disable", { password: PASSWORD }, who);
    expect(res.statusCode, res.body).toBe(204);
    who.cookie = rotated(res.headers["set-cookie"], who.cookie);
    expect((await status(who)).json().enabled).toBe(false);
  });

  test("disabling needs a session", async () => {
    expect((await post("/v1/auth/mfa/disable", { password: PASSWORD })).statusCode).toBe(401);
  });
});

describe("signing in with two-factor on", () => {
  test("the password alone yields a challenge, not a session", async () => {
    const email = uniqueEmail();
    const user = await signUp(stack.app, email);
    const who: Who = { cookie: user.cookie, csrf: user.csrf };
    const started = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);
    const { totpUri } = started.json() as { totpUri: string };
    const secret = secretFrom(totpUri);
    const confirmed = await post("/v1/auth/mfa/confirm", { code: totp(secret) }, who);
    expect(confirmed.statusCode).toBe(204);

    const res = await post("/v1/auth/sign-in", { email, password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ twoFactorRequired: true });
    expect(res.json().csrfToken, "no session token may be handed out yet").toBeUndefined();

    // The challenge cookie is not a session: it cannot read the session endpoint.
    const challenge = rotated(res.headers["set-cookie"], "");
    const peek = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie: challenge } });
    expect(peek.statusCode, "a half-finished sign-in is not signed in").toBe(401);
  });

  test("the wrong password still fails before any challenge", async () => {
    const email = uniqueEmail();
    const user = await signUp(stack.app, email);
    const who: Who = { cookie: user.cookie, csrf: user.csrf };
    const started = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);
    const secret = secretFrom((started.json() as { totpUri: string }).totpUri);
    await post("/v1/auth/mfa/confirm", { code: totp(secret) }, who);

    const res = await post("/v1/auth/sign-in", { email, password: "not the password" });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("invalid_credentials");
  });
});

describe("secrets never leave the server", () => {
  test("the status endpoint returns only whether it is on", async () => {
    const { who } = await enrol();
    expect((await status(who)).json()).toEqual({ enabled: true });
  });

  test("the session endpoint carries neither the secret nor the codes", async () => {
    const { who, secret, backupCodes } = await enrol();
    const res = await stack.app.inject({ method: "GET", url: "/v1/auth/session", headers: { cookie: who.cookie } });
    expect(res.body).not.toContain(secret);
    for (const code of backupCodes) expect(res.body).not.toContain(code);
  });

  test("recovery codes are not stored in the clear", async () => {
    const { backupCodes } = await enrol();
    const rows = await stack.db.platform.execute("select backup_codes from two_factors");
    const stored = JSON.stringify(rows);
    for (const code of backupCodes) {
      expect(stored, "a readable recovery code is as good as no second factor").not.toContain(code);
    }
  });

  test("the status endpoint is never cached", async () => {
    const { who } = await enrol();
    expect((await status(who)).headers["cache-control"]).toBe("no-store");
  });
});
