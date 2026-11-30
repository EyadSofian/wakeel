import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, test } from "vitest";
import type { ModelFactory } from "../src/adapters";
import { createLlm, nearestEffort } from "../src/client";
import { loadRegistry } from "../src/registry";

/**
 * ADR-058 §2: a node asks for a reasoning effort; the client sends the nearest one the model accepts,
 * in the provider's own option, and reports both. The Engosoft pilot spent 2–6 s of hidden reasoning
 * before every step on GPT-6.1 Sol at the provider's default effort.
 */

const ALL = ["none", "low", "medium", "high", "xhigh", "max"];
const entry = (id: string, provider: "openai" | "anthropic", reasoningEfforts: string[]) => ({
  id,
  provider,
  providerModel: id,
  kind: "chat" as const,
  contextWindow: 400_000,
  maxOutput: 128_000,
  capabilities: { vision: false, caching: true, structuredOutput: true, reasoningEfforts },
  prices: { inputPerMTok: 1, outputPerMTok: 2 },
  autonomy: "untested" as const,
  fallback: [],
});

function setup() {
  const seen: { model: string; providerOptions: unknown }[] = [];
  const factory: ModelFactory = {
    language(model) {
      return new MockLanguageModelV4({
        modelId: model.providerModel,
        doStream: async (options) => {
          seen.push({ model: model.id, providerOptions: options.providerOptions });
          return {
            stream: simulateReadableStream({
              chunks: [
                { type: "text-start" as const, id: "t" },
                { type: "text-delta" as const, id: "t", delta: "ok" },
                { type: "text-end" as const, id: "t" },
                {
                  type: "finish" as const,
                  finishReason: { unified: "stop" as const, raw: "stop" },
                  usage: {
                    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                    outputTokens: { total: 5, text: 1, reasoning: 4 },
                  },
                },
              ],
            }),
          };
        },
      });
    },
    embedding() {
      throw new Error("not used");
    },
  };
  const llm = createLlm({
    registry: loadRegistry({
      models: [
        entry("luna", "openai", ALL),
        entry("sol", "openai", ["low", "medium", "high", "xhigh", "max"]),
        entry("plain", "openai", []),
        entry("claude", "anthropic", ["low", "medium", "high"]),
      ],
    }),
    models: factory,
    credentials: {
      workspaceKey: async () => "key",
      platformKey: async () => undefined,
      platformKeysAllowed: async () => false,
    },
    onUsage: async () => {},
    sleep: async () => {},
    random: () => 0.5,
  });
  return { llm, seen };
}

const call = (model: string, reasoning?: "none" | "low" | "medium" | "high") => ({
  model,
  system: "Fixed system text.",
  messages: [{ role: "user" as const, content: "كام lead جالنا امبارح؟" }],
  purpose: "autonomy",
  context: { workspaceId: "ws_1", mode: "live" as const },
  ...(reasoning ? { reasoning } : {}),
});

describe("reasoning effort", () => {
  test("an OpenAI model receives the effort as its provider option, and the result reports it", async () => {
    const s = setup();
    const r = await s.llm.stream(call("luna", "none")).result;
    expect(s.seen).toEqual([{ model: "luna", providerOptions: { openai: { reasoningEffort: "none" } } }]);
    expect(r.reasoning).toEqual({ requested: "none", sent: "none" });
  });

  test("an effort the model does not accept is sent as the nearest one it does", async () => {
    const s = setup();
    const r = await s.llm.stream(call("sol", "none")).result;
    expect(s.seen[0]?.providerOptions).toEqual({ openai: { reasoningEffort: "low" } });
    expect(r.reasoning).toEqual({ requested: "none", sent: "low" });
  });

  test("unset sends nothing, so a published bot keeps the provider's default", async () => {
    const s = setup();
    const r = await s.llm.stream(call("luna")).result;
    expect(s.seen[0]?.providerOptions).toBeUndefined();
    expect(r.reasoning).toBeUndefined();
  });

  test("a model without reasoning, or a provider without a mapping, is called without the option", async () => {
    const s = setup();
    const plain = await s.llm.stream(call("plain", "low")).result;
    const claude = await s.llm.stream(call("claude", "low")).result;
    expect(s.seen.map((x) => x.providerOptions)).toEqual([undefined, undefined]);
    expect(plain.reasoning).toEqual({ requested: "low", sent: null });
    expect(claude.reasoning).toEqual({ requested: "low", sent: null });
  });

  test("reasoning tokens are reported apart from the visible output", async () => {
    const s = setup();
    const r = await s.llm.stream(call("luna", "low")).result;
    expect(r.usage.reasoningTokens).toBe(4);
  });

  test.each([
    [["none", "low", "medium", "high"], "none", "none"],
    [["low", "medium", "high"], "none", "low"],
    [["low", "medium", "high"], "high", "high"],
    [["minimal", "low", "medium"], "high", "medium"],
    [["medium"], "none", "medium"],
    [[], "low", null],
  ])("accepted %j, requested %s → %s", (accepted, requested, sent) => {
    expect(nearestEffort(accepted, requested as "none" | "low" | "medium" | "high")).toBe(sent);
  });
});
