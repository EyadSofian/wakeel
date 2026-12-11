import { describe, expect, test } from "vitest";
import { studioOrigins } from "../src/session";

/**
 * Which origins count as the Studio (ADR-066 §2.3).
 *
 * The rule is one configured origin. The single exception is loopback: `localhost:5173` and
 * `127.0.0.1:5173` are the same server on the same machine, and a developer who types the other
 * one gets `csrf_failed` on every mutation with nothing to say why. That cost an afternoon.
 *
 * The exception has to be impossible to widen. It applies only when the **configured** origin is
 * itself loopback, so a deployment configured with a public host accepts that host and nothing
 * else — which is what the first half of these tests is for.
 */

describe("a configured public origin accepts only itself", () => {
  test.each([
    "https://wakeelk.org",
    "https://studio.wakeelk.org",
    "https://wakeelk.org:8443",
    "http://192.168.1.10:5173",
  ])("%s", (origin) => {
    expect([...studioOrigins(origin)]).toEqual([origin]);
  });

  /*
   * The attack this guards against: a production deployment that quietly also trusts localhost
   * would accept a request forged by anything running on the visitor's own machine.
   */
  test("production never gains a loopback alias", () => {
    const allowed = studioOrigins("https://wakeelk.org");
    expect(allowed.has("http://localhost:5173")).toBe(false);
    expect(allowed.has("http://127.0.0.1:5173")).toBe(false);
    expect(allowed.has("https://localhost")).toBe(false);
  });

  test("a host that merely contains the word localhost is not loopback", () => {
    expect([...studioOrigins("https://localhost.attacker.test")]).toEqual(["https://localhost.attacker.test"]);
  });
});

describe("a configured loopback origin accepts its own aliases", () => {
  test("127.0.0.1 also accepts localhost, on the same port and scheme", () => {
    const allowed = studioOrigins("http://127.0.0.1:5173");
    expect(allowed.has("http://127.0.0.1:5173")).toBe(true);
    expect(allowed.has("http://localhost:5173")).toBe(true);
  });

  test("localhost also accepts 127.0.0.1", () => {
    const allowed = studioOrigins("http://localhost:5173");
    expect(allowed.has("http://localhost:5173")).toBe(true);
    expect(allowed.has("http://127.0.0.1:5173")).toBe(true);
  });

  /*
   * The alias is the same origin spelled differently, not a free pass for loopback generally: a
   * different port is a different server, and http is not https.
   */
  test("the port must match", () => {
    const allowed = studioOrigins("http://127.0.0.1:5173");
    expect(allowed.has("http://localhost:4173")).toBe(false);
    expect(allowed.has("http://localhost")).toBe(false);
  });

  test("the scheme must match", () => {
    const allowed = studioOrigins("http://127.0.0.1:5173");
    expect(allowed.has("https://localhost:5173")).toBe(false);
  });

  test("another machine on the network is not an alias", () => {
    const allowed = studioOrigins("http://127.0.0.1:5173");
    expect(allowed.has("http://192.168.1.10:5173")).toBe(false);
  });
});

describe("a value that is not a URL", () => {
  /*
   * Configuration can hold anything. Whatever it holds is compared literally rather than
   * throwing at boot or, worse, falling open.
   */
  test.each(["", "not a url", "wakeelk.org"])("%j is matched literally and nothing else", (value) => {
    expect([...studioOrigins(value)]).toEqual([value]);
  });
});
