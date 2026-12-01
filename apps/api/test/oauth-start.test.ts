import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, startStack } from "./stack";

/**
 * Starting a configured OAuth sign-in (ADR-066 §4).
 *
 * `oauth.test.ts` runs a stack with no credentials, so it can only prove the refusals. This stack
 * has credentials, which is the only way to reach the code that builds an authorization URL.
 *
 * The thing under test is the pair the provider round trip needs: the `state` and PKCE values go
 * into the URL, and better-auth stores its half of them in a cookie. If that cookie is not sent to
 * the browser, the callback has nothing to compare against and the provider's answer is rejected
 * with `state_mismatch` — a sign-in that cannot succeed, from a route that answered 200.
 *
 * Nothing is sent to Google: only the URL and the cookies that must accompany it are built.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({
    social: { google: { clientId: "test-google-client-id", clientSecret: "test-google-client-secret" } },
  });
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

const start = (provider = "google") =>
  stack.app.inject({ method: "POST", url: `/v1/auth/social/${provider}`, payload: {}, headers: { origin: STUDIO } });

const cookiesOf = (res: Awaited<ReturnType<typeof start>>): string[] => {
  const raw = res.headers["set-cookie"];
  return Array.isArray(raw) ? raw : raw === undefined ? [] : [String(raw)];
};

describe("a configured provider", () => {
  test("is advertised", async () => {
    const res = await stack.app.inject({ method: "GET", url: "/v1/auth/providers" });
    expect(res.json().providers).toEqual(["google"]);
  });

  test("an unconfigured provider is still refused", async () => {
    expect((await start("github")).statusCode).toBe(404);
  });
});

describe("the authorization URL", () => {
  test("goes to the provider, with state and PKCE", async () => {
    const res = await start();
    expect(res.statusCode).toBe(200);
    const url = new URL(res.json().url as string);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("code_challenge")).toBeTruthy();
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });

  test("sends the browser back to this api's own callback path", async () => {
    const url = new URL((await start()).json().url as string);
    expect(url.searchParams.get("redirect_uri")).toBe("https://api.wakeel.test/v1/auth/callback/google");
  });
});

describe("the state cookie that the callback checks against", () => {
  test("is sent to the browser", async () => {
    const cookies = cookiesOf(await start());
    expect(cookies.join(" "), "the response must set the OAuth state cookie").toContain("state");
    expect(cookies.length, "no cookie was set, so the callback cannot verify the state").toBeGreaterThan(0);
  });

  test("holds the same state that the authorization URL carries", async () => {
    const res = await start();
    const state = new URL(res.json().url as string).searchParams.get("state");
    expect(state).toBeTruthy();
    const jar = cookiesOf(res).join(" ");
    expect(decodeURIComponent(jar)).toContain(state as string);
  });

  test("cannot be read by script and is only sent over https", async () => {
    const stateCookie = cookiesOf(await start()).find((c) => c.includes("state"));
    expect(stateCookie, "no state cookie to inspect").toBeDefined();
    expect(stateCookie).toContain("HttpOnly");
    expect(stateCookie).toContain("Secure");
  });

  test("no session cookie is issued before the provider has answered", async () => {
    expect(cookiesOf(await start()).join(" ")).not.toContain("session_token");
  });
});
