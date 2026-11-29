import { afterEach, describe, expect, test, vi } from "vitest";
import { rerankThroughEgress } from "../adapters/service";

/**
 * The reranker's transport through egress. In the Engosoft pilot a reranker that did not answer
 * (egress `fetch_failed`) reached the model as "Requests to {host} are not allowed"; only a refusal
 * is `fetch_blocked`, and anything else is `model_unavailable`, which the client retries.
 */

const request = {
  url: "https://tei.example.test/rerank",
  headers: { "content-type": "application/json" },
  body: { query: "كورس بريمافيرا", texts: ["Primavera P6"] },
  context: { workspaceId: "ws_fixture", mode: "live" as const },
  tenantUrl: true,
};
const transport = rerankThroughEgress({ egressUrl: "http://egress.test", egressToken: "t" });
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: "about:blank", title: "x", status, code, fix: "x", requestId: "r" }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

afterEach(() => vi.unstubAllGlobals());

describe("rerankThroughEgress", () => {
  test("a refused address stays fetch_blocked", async () => {
    vi.stubGlobal("fetch", async () => problem(403, "fetch_blocked"));
    await expect(transport(request)).rejects.toMatchObject({ code: "fetch_blocked" });
  });

  test.each([
    [502, "fetch_failed"],
    [429, "rate_limited"],
    [500, "internal_error"],
  ])("egress %s %s is model_unavailable, not a refusal", async (status, code) => {
    vi.stubGlobal("fetch", async () => problem(status, code));
    await expect(transport(request)).rejects.toMatchObject({ code: "model_unavailable" });
  });

  test("an answer passes through decoded", async () => {
    const body = Buffer.from(JSON.stringify([{ index: 0, score: 0.8 }])).toString("base64");
    vi.stubGlobal("fetch", async () => Response.json({ status: 200, body }));
    await expect(transport(request)).resolves.toEqual({ status: 200, body: [{ index: 0, score: 0.8 }] });
  });
});
