import { createLogger } from "@wakeel/telemetry";
import { describe, expect, test } from "vitest";
import { buildApp } from "../src/app";

/**
 * Security finding F-02: behind the edge Caddy (and, for wakeelk.org/v1, the Studio's Caddy too)
 * every request reached the api from a container address, so `request.ip` was the same for every
 * visitor. Per-address limits became one limit for everyone, audit entries carried the proxy's
 * address, and Polar got an internal address for fraud and tax checks.
 */
function app() {
  const a = buildApp({ role: "all", logger: createLogger({ service: "api", level: "silent" }) });
  a.get("/__ip", async (request) => ({ ip: request.ip }));
  return a;
}

const ipOf = async (remoteAddress: string, forwarded?: string) => {
  const res = await app().inject({
    method: "GET",
    url: "/__ip",
    remoteAddress,
    ...(forwarded ? { headers: { "x-forwarded-for": forwarded } } : {}),
  });
  return (res.json() as { ip: string }).ip;
};

describe("the client address behind our own proxies", () => {
  test("one hop: the edge on the private network forwards the visitor's address", async () => {
    expect(await ipOf("172.18.0.4", "203.0.113.7")).toBe("203.0.113.7");
  });

  test("two hops: edge, then the Studio's Caddy, still give the visitor's address", async () => {
    expect(await ipOf("172.18.0.5", "203.0.113.7, 172.18.0.3")).toBe("203.0.113.7");
  });

  test("a sender on the public internet cannot choose its address with the header", async () => {
    expect(await ipOf("198.51.100.9", "1.2.3.4")).toBe("198.51.100.9");
  });

  test("a visitor's own fake header in front of the real one is not believed", async () => {
    // The edge appends the address it saw; whatever the visitor sent stands further left.
    expect(await ipOf("172.18.0.4", "1.2.3.4, 203.0.113.7")).toBe("203.0.113.7");
  });

  test("with no proxy in front (local development) the socket address is used", async () => {
    expect(await ipOf("127.0.0.1")).toBe("127.0.0.1");
  });
});
