import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, signUp, startStack, uniqueEmail } from "./stack";
import { rotated, secretFrom, totp } from "./totp";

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

/**
 * Guessing the sign-in code (security finding F-01). better-auth allows five tries per challenge,
 * but a correct password hands out a new challenge every time, so without a cap per account a
 * stolen password plus enough sign-ins would walk the million six-digit codes. The cap counts every
 * wrong code for the account, whichever challenge it came through.
 */
describe("guessing the sign-in code", () => {
  /** The half-finished sign-in cookie better-auth sets with a challenge. */
  const challengeOf = (raw: unknown): string => {
    const all = Array.isArray(raw) ? (raw as string[]) : typeof raw === "string" ? [raw] : [];
    const found = all.find((v) => v.includes("two_factor="))?.split(";")[0];
    if (!found) throw new Error("sign-in set no two-factor challenge cookie");
    return found;
  };

  /** An account with two-factor on, and a way to start a fresh sign-in challenge for it. */
  async function enrolledAccount() {
    const email = uniqueEmail();
    const user = await signUp(stack.app, email);
    const who: Who = { cookie: user.cookie, csrf: user.csrf };
    const started = await post("/v1/auth/mfa/enrol", { password: PASSWORD }, who);
    const secret = secretFrom((started.json() as { totpUri: string }).totpUri);
    expect((await post("/v1/auth/mfa/confirm", { code: totp(secret) }, who)).statusCode).toBe(204);
    const signIn = () => post("/v1/auth/sign-in", { email, password: PASSWORD });
    const challenge = async () => {
      const res = await signIn();
      expect(res.statusCode, res.body).toBe(200);
      return challengeOf(res.headers["set-cookie"]);
    };
    return { secret, signIn, challenge };
  }

  const answer = (path: "verify" | "recover", challenge: string, code: string) =>
    stack.app.inject({
      method: "POST",
      url: `/v1/auth/mfa/${path}`,
      payload: { code },
      headers: { origin: STUDIO, cookie: challenge },
    });

  /** A six-digit code that is not the current one, nor one either side of it. */
  const wrongCode = (secret: string): string => {
    const near = new Set([totp(secret, -1), totp(secret), totp(secret, 1)]);
    for (let n = 0; ; n++) {
      const code = String(n).padStart(6, "0");
      if (!near.has(code)) return code;
    }
  };

  test("ten wrong codes across fresh challenges lock the account, even for the right code", async () => {
    const { secret, signIn, challenge } = await enrolledAccount();
    const bad = wrongCode(secret);
    for (let round = 0; round < 2; round++) {
      const c = await challenge();
      for (let i = 0; i < 5; i++) expect((await answer("verify", c, bad)).statusCode).toBe(401);
    }

    // A new challenge is refused outright, so no further guesses can be made.
    const more = await signIn();
    expect(more.statusCode, more.body).toBe(429);
    expect(more.json().code).toBe("rate_limited");
  });

  test("a challenge already open stops accepting codes once the account is locked", async () => {
    const { secret, challenge } = await enrolledAccount();
    const bad = wrongCode(secret);
    const open = await challenge();
    for (let round = 0; round < 2; round++) {
      const c = await challenge();
      for (let i = 0; i < 5; i++) await answer("verify", c, bad);
    }
    const late = await answer("verify", open, totp(secret));
    expect(late.statusCode, "the right code must not get past a locked account").toBe(429);
  });

  test("wrong recovery codes count towards the same cap", async () => {
    const { signIn, challenge } = await enrolledAccount();
    for (let round = 0; round < 2; round++) {
      const c = await challenge();
      for (let i = 0; i < 5; i++) expect((await answer("recover", c, "ZZZZZZZZZZ")).statusCode).toBe(401);
    }
    expect((await signIn()).statusCode).toBe(429);
  });

  test("a few wrong codes, then the right one, still signs in", async () => {
    const { secret, challenge } = await enrolledAccount();
    const c = await challenge();
    for (let i = 0; i < 3; i++) expect((await answer("verify", c, wrongCode(secret))).statusCode).toBe(401);
    const ok = await answer("verify", c, totp(secret));
    expect(ok.statusCode, ok.body).toBe(204);
  });

  test("another account is not locked by someone guessing at the first", async () => {
    const first = await enrolledAccount();
    const second = await enrolledAccount();
    for (let round = 0; round < 2; round++) {
      const c = await first.challenge();
      for (let i = 0; i < 5; i++) await answer("verify", c, wrongCode(first.secret));
    }
    const c = await second.challenge();
    expect((await answer("verify", c, totp(second.secret))).statusCode).toBe(204);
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
