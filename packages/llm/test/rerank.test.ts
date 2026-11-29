import { AppError } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { createLlm, type UsageEvent } from "../src/client";
import { loadRegistry } from "../src/registry";

const entry = (provider: "tei" | "cohere") => ({
  id: `rerank-${provider}`,
  provider,
  providerModel: "rerank-fixture",
  kind: "rerank",
  contextWindow: 8192,
  maxOutput: 1,
  capabilities: { vision: false, caching: false, structuredOutput: false },
  prices: null,
  autonomy: "unsupported",
  fallback: [],
});
const request = {
  model: "rerank-tei",
  query: "الأوردر فين؟",
  documents: ["سياسة الاسترجاع", "الطلب خرج للشحن"],
  purpose: "kb_rerank",
  context: { workspaceId: "ws_fixture", mode: "eval" as const },
};

describe("direct rerank adapters", () => {
  test.each(["tei", "cohere"] as const)(
    "%s parses its documented shape, sends original Arabic and meters eval traffic",
    async (provider) => {
      const calls: unknown[] = [],
        events: UsageEvent[] = [];
      const llm = createLlm({
        registry: loadRegistry({ models: [entry(provider)] }),
        credentials: {
          workspaceKey: async () => ({
            apiKey: "secret-canary",
            ...(provider === "tei" ? { baseURL: "https://tei.example.test" } : {}),
          }),
          platformKey: async () => undefined,
          platformKeysAllowed: async () => false,
        },
        onUsage: async (e) => {
          events.push(e);
        },
        rerankFetch: async (r) => {
          calls.push(r);
          return {
            status: 200,
            body:
              provider === "tei"
                ? [
                    { index: 1, score: 0.9 },
                    { index: 0, score: 0.2 },
                  ]
                : {
                    results: [
                      { index: 1, relevance_score: 0.9 },
                      { index: 0, relevance_score: 0.2 },
                    ],
                  },
          };
        },
      });
      const result = await llm.rerank({ ...request, model: `rerank-${provider}` });
      expect(result).toEqual([
        { index: 1, score: 0.9 },
        { index: 0, score: 0.2 },
      ]);
      expect(calls[0]).toMatchObject({ body: { query: request.query }, tenantUrl: provider === "tei" });
      expect(events[0]).toMatchObject({ kind: "rerank_units", rerankUnits: 2, mode: "eval", keySource: "workspace" });
      expect(JSON.stringify(events)).not.toContain("secret-canary");
    },
  );

  test("a tenant-supplied TEI URL requires the egress adapter; default transport never fetches it", async () => {
    const llm = createLlm({
      registry: loadRegistry({ models: [entry("tei")] }),
      credentials: {
        workspaceKey: async () => ({ apiKey: "secret-canary", baseURL: "http://127.0.0.1" }),
        platformKey: async () => undefined,
        platformKeysAllowed: async () => false,
      },
      onUsage: async () => {},
    });
    await expect(llm.rerank(request)).rejects.toMatchObject({ code: "fetch_blocked" });
  });

  test("malformed provider scores fail without being returned or logged", async () => {
    const llm = createLlm({
      registry: loadRegistry({ models: [entry("tei")] }),
      credentials: {
        workspaceKey: async () => ({ apiKey: "secret-canary", baseURL: "https://tei.example.test" }),
        platformKey: async () => undefined,
        platformKeysAllowed: async () => false,
      },
      onUsage: async () => {},
      rerankFetch: async () => ({ status: 200, body: [{ index: 99, score: 1 }] }),
    });
    await expect(llm.rerank(request)).rejects.toMatchObject({ code: "model_unavailable" });
  });
  describe("a reranker that does not answer (the Engosoft pilot: busy under load)", () => {
    const flaky = (failures: (() => never | { status: number; body: unknown })[]) => {
      const sleeps: number[] = [];
      let calls = 0;
      const llm = createLlm({
        registry: loadRegistry({ models: [entry("tei")] }),
        credentials: {
          workspaceKey: async () => ({ apiKey: "k", baseURL: "https://tei.example.test" }),
          platformKey: async () => undefined,
          platformKeysAllowed: async () => false,
        },
        onUsage: async () => {},
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        random: () => 0.5,
        rerankFetch: async () => {
          const next = failures[calls++];
          if (next) return next();
          return {
            status: 200,
            body: [
              { index: 1, score: 0.9 },
              { index: 0, score: 0.2 },
            ],
          };
        },
      });
      return { llm, sleeps, calls: () => calls };
    };

    test("an unreachable reranker or a 5xx/429 is retried twice with backoff", async () => {
      const s = flaky([
        () => {
          throw new AppError("model_unavailable");
        },
        () => ({ status: 503, body: "busy" }),
      ]);
      await expect(s.llm.rerank(request)).resolves.toHaveLength(2);
      expect(s.calls()).toBe(3);
      expect(s.sleeps).toEqual([500, 1_000]);
    });

    test("after three failures the search fails with model_unavailable", async () => {
      const busy = () => ({ status: 429, body: "slow down" });
      const s = flaky([busy, busy, busy]);
      await expect(s.llm.rerank(request)).rejects.toMatchObject({ code: "model_unavailable" });
      expect(s.calls()).toBe(3);
    });

    test("a refused address or a rejected key is not retried", async () => {
      const blocked = flaky([
        () => {
          throw new AppError("fetch_blocked");
        },
      ]);
      await expect(blocked.llm.rerank(request)).rejects.toMatchObject({ code: "fetch_blocked" });
      expect(blocked.calls()).toBe(1);
      const denied = flaky([() => ({ status: 401, body: "no" })]);
      await expect(denied.llm.rerank(request)).rejects.toMatchObject({ code: "model_auth_failed" });
      expect(denied.calls()).toBe(1);
    });
  });
});
