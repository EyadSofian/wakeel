import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { STUDIO, type Stack, startStack } from "./stack";

/**
 * OAuth surface and its refusals (ADR-066 §4).
 *
 * This stack has no provider credentials, which is the state every deployment starts in. What is
 * proved here is that an unconfigured provider is advertised nowhere and refused everywhere, and
 * that better-auth's router is not reachable beyond the one callback path. A real sign-in with
 * Google or GitHub is a separate gate and is not claimed by this file.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
}, 180_000);

afterAll(async () => {
  await stack?.stop();
});

const get = (url: string) => stack.app.inject({ method: "GET", url });
const post = (url: string, headers: Record<string, string> = {}) =>
  stack.app.inject({ method: "POST", url, payload: {}, headers: { origin: STUDIO, ...headers } });

describe("provider advertisement", () => {
  test("lists nothing when nothing is configured", async () => {
    const res = await get("/v1/auth/providers");
    expect(res.statusCode).toBe(200);
    expect(res.json().providers).toEqual([]);
  });

  test("the answer is never cached", async () => {
    expect((await get("/v1/auth/providers")).headers["cache-control"]).toBe("no-store");
  });
});

describe("starting a sign-in", () => {
  test.each(["google", "github"])("%s is refused while it has no credentials", async (provider) => {
    const res = await post(`/v1/auth/social/${provider}`);
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("provider_not_configured");
  });

  test("a provider we do not support is refused", async () => {
    const res = await post("/v1/auth/social/facebook");
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("provider_not_configured");
  });

  test("apple is not supported in this release", async () => {
    const res = await post("/v1/auth/social/apple");
    expect(res.statusCode).toBe(404);
  });

  test("it is refused from another origin", async () => {
    const res = await stack.app.inject({
      method: "POST",
      url: "/v1/auth/social/google",
      payload: {},
      headers: { origin: "https://evil.test" },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("the callback path", () => {
  test("an unknown provider is not found", async () => {
    expect((await get("/v1/auth/callback/facebook")).statusCode).toBe(404);
  });

  test("a callback with no state or code does not sign anyone in", async () => {
    const res = await get("/v1/auth/callback/google");
    expect(res.statusCode).not.toBe(200);
    const cookies = res.headers["set-cookie"];
    const all = Array.isArray(cookies) ? cookies.join(" ") : String(cookies ?? "");
    expect(all, "no session cookie may be issued").not.toContain("session_token");
  });

  test("a forged state is not accepted", async () => {
    const res = await get("/v1/auth/callback/google?code=fake-code&state=forged-state");
    const cookies = res.headers["set-cookie"];
    const all = Array.isArray(cookies) ? cookies.join(" ") : String(cookies ?? "");
    expect(all).not.toContain("session_token");
  });
});

describe("better-auth's own router stays unreachable", () => {
  /**
   * better-auth is mounted at basePath /v1/auth, but only the callback path is registered with
   * Fastify. These are real endpoints of its router; none of them should answer, or the public
   * surface would silently include methods this product does not offer.
   */
  test.each([
    ["POST", "/v1/auth/sign-in/social"],
    ["POST", "/v1/auth/sign-up/email"],
    ["POST", "/v1/auth/sign-in/email"],
    ["GET", "/v1/auth/list-sessions"],
    ["POST", "/v1/auth/revoke-sessions"],
    ["POST", "/v1/auth/update-user"],
    ["POST", "/v1/auth/change-email"],
    ["POST", "/v1/auth/delete-user"],
    ["GET", "/v1/auth/ok"],
    ["GET", "/v1/auth/error"],
  ])("%s %s is not served", async (method, url) => {
    const res = await stack.app.inject({
      method: method as "GET" | "POST",
      url,
      ...(method === "POST" ? { payload: {} } : {}),
      headers: { origin: STUDIO },
    });
    expect(res.statusCode, `${method} ${url} answered ${res.statusCode}`).toBe(404);
  });

  test("the paths this product does offer still work", async () => {
    // Guards the test above from passing because the whole prefix broke.
    expect((await get("/v1/auth/providers")).statusCode).toBe(200);
    expect((await get("/v1/auth/session")).statusCode).toBe(401);
  });
});
