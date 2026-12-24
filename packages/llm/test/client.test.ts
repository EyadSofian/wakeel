import { APICallError } from "ai";
import { MockEmbeddingModelV4, MockLanguageModelV4, MockTranscriptionModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, test, vi } from "vitest";
import type { Credential, ModelFactory } from "../src/adapters";
import { audioDurationMs } from "../src/audio";
import { createLlm, type LlmDeps, type UsageEvent } from "../src/client";
import { loadRegistry } from "../src/registry";

/**
 * Task 6.1: the client over the AI SDK, with the SDK's own mock models standing in for providers.
 * Acceptance: a usage event per call with the correct cost; a 429 triggers retry then fallback.
 */

const entry = (id: string, fallback: string[] = [], kind: "chat" | "embedding" = "chat") => ({
  id,
  provider: "anthropic" as const,
  providerModel: `${id}-provider`,
  kind,
  contextWindow: 200_000,
  maxOutput: 8_000,
  capabilities: { vision: false, caching: true, structuredOutput: true },
  prices: { inputPerMTok: 3, outputPerMTok: 15, cacheReadPerMTok: 0.3, cacheWritePerMTok: 3.75 },
  autonomy: "untested" as const,
  fallback,
});
const reg = loadRegistry({ models: [entry("main", ["backup"]), entry("backup"), entry("embed", [], "embedding")] });

const usage = {
  inputTokens: { total: 1_200, noCache: 200, cacheRead: 1_000, cacheWrite: 0 },
  outputTokens: { total: 50, text: 50, reasoning: 0 },
};
const streamOf = (text: string[]) => ({
  stream: simulateReadableStream({
    chunks: [
      { type: "text-start" as const, id: "t" },
      ...text.map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
      { type: "text-end" as const, id: "t" },
      { type: "finish" as const, finishReason: { unified: "stop" as const, raw: "end_turn" }, usage },
    ],
  }),
});
const rateLimited = () =>
  new APICallError({
    message: "rate limited",
    url: "https://x",
    requestBodyValues: {},
    statusCode: 429,
    isRetryable: true,
  });
const unauthorized = () =>
  new APICallError({
    message: "bad key",
    url: "https://x",
    requestBodyValues: {},
    statusCode: 401,
    isRetryable: false,
  });

function setup(
  behaviour: Record<string, () => unknown>,
  keys: {
    workspace?: string;
    platform?: string | null;
    allowed?: (workspaceId: string, model: string) => boolean;
  } = {},
) {
  const events: UsageEvent[] = [];
  const sleeps: number[] = [];
  const calls: { model: string; credential: Credential }[] = [];
  const factory: ModelFactory = {
    language(model, credential) {
      calls.push({ model: model.id, credential });
      return new MockLanguageModelV4({
        modelId: model.providerModel,
        doStream: async () => {
          const result = (behaviour[model.id] ?? (() => streamOf(["ok"])))();
          if (result instanceof Error) throw result;
          return result as ReturnType<typeof streamOf>;
        },
      });
    },
    embedding(model, credential) {
      calls.push({ model: model.id, credential });
      return new MockEmbeddingModelV4({
        doEmbed: async ({ values }) => ({
          embeddings: values.map(() => [0.1, 0.2]),
          usage: { tokens: 21 * values.length },
          warnings: [],
        }),
      });
    },
  };
  const deps: LlmDeps = {
    registry: reg,
    models: factory,
    credentials: {
      workspaceKey: async () => keys.workspace,
      platformKey: async () => (keys.platform === null ? undefined : (keys.platform ?? "platform-key")),
    },
    ...(keys.allowed
      ? { plan: { allowsModel: async (ws: string, model: string) => keys.allowed?.(ws, model) ?? true } }
      : {}),
    onUsage: async (e) => {
      events.push(e);
    },
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
  };
  return { llm: createLlm(deps), deps, events, sleeps, calls };
}

const request = {
  model: "main",
  system: "Fixed system text.",
  messages: [{ role: "user" as const, content: "مرحبا" }],
  purpose: "test",
  context: { workspaceId: "ws_1", mode: "live" as const, turnId: "turn_1" },
};

describe("stream", () => {
  test("provider exceptions containing secrets never reach the SDK's default console logger", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const s = setup({
        main: () =>
          new APICallError({
            message: "rejected secret-canary",
            url: "https://provider.invalid",
            requestBodyValues: { apiKey: "secret-canary" },
            statusCode: 401,
            isRetryable: false,
          }),
      });
      await expect(s.llm.stream(request).result).rejects.toMatchObject({ code: "model_auth_failed" });
      expect(logged).not.toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });
  test("streams text and emits one usage event with the cost from the registry", async () => {
    const s = setup({ main: () => streamOf(["أهلاً", " بيك"]) });
    const handle = s.llm.stream(request);
    const chunks: string[] = [];
    for await (const c of handle.textStream) chunks.push(c);
    const result = await handle.result;
    expect(chunks.join("")).toBe("أهلاً بيك");
    expect(result).toMatchObject({ text: "أهلاً بيك", finishReason: "stop", model: "main" });
    expect(s.events).toEqual([
      {
        kind: "llm_tokens",
        workspaceId: "ws_1",
        mode: "live",
        turnId: "turn_1",
        model: "main",
        provider: "anthropic",
        keySource: "platform",
        purpose: "test",
        usage: { inputTokens: 200, cachedInputTokens: 1_000, cacheWriteTokens: 0, outputTokens: 50 },
        // 200 × $3 + 1,000 × $0.30 + 50 × $15 = 600 + 300 + 750 micro-USD.
        costMicroUsd: 1_650,
      },
    ]);
  });

  test("a 429 is retried, then the fallback model answers; each attempt waits longer", async () => {
    const s = setup({ main: rateLimited, backup: () => streamOf(["من الاحتياطي"]) });
    const handle = s.llm.stream(request);
    for await (const _ of handle.textStream) {
      // drain
    }
    const result = await handle.result;
    expect(s.calls.map((c) => c.model)).toEqual(["main", "main", "main", "backup"]);
    expect(s.sleeps).toEqual([500, 1_000]);
    expect(result).toMatchObject({ text: "من الاحتياطي", model: "backup" });
    expect(s.events.map((e) => e.model)).toEqual(["backup"]);
  });

  describe("a provider stream that goes silent", () => {
    /** Timers the test fires by hand, so nothing waits on real time. */
    function manualTimers() {
      const pending = new Map<number, { fn: () => void; ms: number }>();
      let id = 0;
      return {
        timers: {
          setTimeout: (fn: () => void, ms: number) => {
            pending.set(++id, { fn, ms });
            return id;
          },
          clearTimeout: (h: unknown) => {
            pending.delete(h as number);
          },
        },
        /** Fires every timer still pending (the provider said nothing for that long). */
        fire: () => {
          for (const [key, t] of [...pending]) {
            pending.delete(key);
            t.fn();
          }
        },
        delays: () => [...pending.values()].map((t) => t.ms),
      };
    }
    const silent = () => ({ stream: new ReadableStream({ start() {} }) });
    const waitFor = async (cond: () => boolean) => {
      for (let i = 0; i < 1_000 && !cond(); i++) await new Promise((r) => setImmediate(r));
    };

    test("is abandoned after 30 s without any data and retried at once, before any text was shown", async () => {
      const t = manualTimers();
      let attempts = 0;
      const s = setup({ main: () => (++attempts === 1 ? silent() : streamOf(["تمام"])) });
      const llm = createLlm({ ...s.deps, timers: t.timers });
      const handle = llm.stream(request);
      await waitFor(() => t.delays().length > 0);
      expect(t.delays()).toEqual([30_000]);
      t.fire();
      const result = await handle.result;
      expect(attempts).toBe(2);
      expect(result.text).toBe("تمام");
    });

    test("a reply that keeps writing is never cut, however long it takes", async () => {
      const t = manualTimers();
      const s = setup({ main: () => streamOf(Array.from({ length: 200 }, () => "كلمة ")) });
      const llm = createLlm({ ...s.deps, timers: t.timers });
      const result = await llm.stream(request).result;
      expect(result.text).toBe("كلمة ".repeat(200));
    });
  });

  test("when every model is unavailable the call fails with model_unavailable", async () => {
    const s = setup({ main: rateLimited, backup: rateLimited });
    const handle = s.llm.stream(request);
    await expect(handle.result).rejects.toMatchObject({ code: "model_unavailable" });
    expect(s.events).toEqual([]);
  });

  test("a rejected key is model_auth_failed at once: no retry, no fallback", async () => {
    const s = setup({ main: unauthorized });
    await expect(s.llm.stream(request).result).rejects.toMatchObject({ code: "model_auth_failed" });
    expect(s.calls.map((c) => c.model)).toEqual(["main"]);
  });
});

describe("credentials (ADR-088: platform-managed keys)", () => {
  test("the platform's key is used even when the workspace stored its own", async () => {
    const s = setup({}, { workspace: "ws-key" });
    await s.llm.stream(request).result;
    expect(s.calls[0]?.credential).toEqual({ apiKey: "platform-key", source: "platform" });
    expect(s.events[0]?.keySource).toBe("platform");
  });

  test("a provider the platform does not offer uses the workspace's own key", async () => {
    const s = setup({}, { workspace: "ws-key", platform: null });
    await s.llm.stream(request).result;
    expect(s.calls[0]?.credential).toEqual({ apiKey: "ws-key", source: "workspace" });
    expect(s.events[0]?.keySource).toBe("workspace");
  });

  test("with no platform key and no workspace key, the call fails as the platform's problem, never asking for a key", async () => {
    const s = setup({}, { platform: null });
    await expect(s.llm.stream(request).result).rejects.toMatchObject({ code: "model_unavailable_platform" });
    expect(s.calls).toEqual([]);
  });
});

describe("plan gating (ADR-088 §3.3)", () => {
  test("a model above the workspace's plan is refused before any provider call", async () => {
    const s = setup({}, { allowed: (_ws, model) => model !== "main" });
    await expect(s.llm.stream(request).result).rejects.toMatchObject({ code: "model_not_in_plan" });
    expect(s.calls).toEqual([]);
    expect(s.events).toEqual([]);
  });

  test("the plan is asked about the requested model for this workspace", async () => {
    const asked: string[] = [];
    const s = setup(
      {},
      {
        allowed: (ws, model) => {
          asked.push(`${ws}/${model}`);
          return true;
        },
      },
    );
    await s.llm.stream(request).result;
    expect(asked).toEqual([`${request.context.workspaceId}/main`]);
  });

  test("the registry's fallbacks are the platform's failover and are not gated", async () => {
    const s = setup(
      { main: rateLimited, backup: () => streamOf(["ok"]) },
      { allowed: (_ws, model) => model === "main" },
    );
    const handle = s.llm.stream(request);
    for await (const _ of handle.textStream) {
      // drain
    }
    expect((await handle.result).model).toBe("backup");
  });
});

describe("embed", () => {
  test("embeds every value and emits an embedding usage event", async () => {
    const s = setup({});
    const out = await s.llm.embed({
      model: "embed",
      values: ["أ", "ب"],
      purpose: "kb",
      context: { workspaceId: "ws_1", mode: "live" },
    });
    expect(out.embeddings).toEqual([
      [0.1, 0.2],
      [0.1, 0.2],
    ]);
    expect(s.events[0]).toMatchObject({
      kind: "embedding_tokens",
      usage: { inputTokens: 42, outputTokens: 0 },
      costMicroUsd: 126,
    });
  });
});

describe("readImage (ADR-040, the OCR tier)", () => {
  const vision = loadRegistry({
    models: [
      { ...entry("eyes", ["eyes-backup"]), capabilities: { vision: true, caching: false, structuredOutput: true } },
      { ...entry("eyes-backup"), capabilities: { vision: true, caching: false, structuredOutput: true } },
      entry("blind"),
    ],
  });
  const image = { image: new Uint8Array([0x89, 0x50, 0x4e, 0x47]), mediaType: "image/png" as const };
  const read = {
    model: "eyes",
    system: "Fixed OCR instructions.",
    instruction: "Transcribe this page.",
    ...image,
    purpose: "kb_ocr",
    context: { workspaceId: "ws_1", mode: "live" as const },
  };

  function visionSetup(behaviour: Record<string, () => unknown>) {
    const seen: unknown[] = [];
    const events: UsageEvent[] = [];
    const llm = createLlm({
      registry: vision,
      models: {
        language: (model) =>
          new MockLanguageModelV4({
            modelId: model.providerModel,
            doStream: async (options) => {
              seen.push(options.prompt);
              const result = (behaviour[model.id] ?? (() => streamOf(["ok"])))();
              if (result instanceof Error) throw result;
              return result as ReturnType<typeof streamOf>;
            },
          }),
        embedding: () => {
          throw new Error("unused");
        },
      },
      credentials: {
        workspaceKey: async () => "k",
        platformKey: async () => "p",
      },
      onUsage: async (e) => void events.push(e),
      sleep: async () => {},
      random: () => 0.5,
    });
    return { llm, seen, events };
  }

  test("sends the instruction and the image as user content, returns the text, records usage", async () => {
    const s = visionSetup({ eyes: () => streamOf(["# إيصال", " استلام"]) });
    const out = await s.llm.readImage(read);
    expect(out.text).toBe("# إيصال استلام");
    const prompt = JSON.stringify(s.seen[0]);
    expect(prompt).toContain("Fixed OCR instructions.");
    expect(prompt).toContain("Transcribe this page.");
    expect(prompt).toContain('"type":"file"');
    expect(s.events).toHaveLength(1);
    expect(s.events[0]).toMatchObject({ kind: "llm_tokens", purpose: "kb_ocr", model: "eyes" });
  });

  test("a model without vision is refused with model_lacks_vision", async () => {
    const s = visionSetup({});
    await expect(s.llm.readImage({ ...read, model: "blind" })).rejects.toMatchObject({ code: "model_lacks_vision" });
  });

  test("retries a 429 then falls back to the next vision model", async () => {
    const s = visionSetup({ eyes: () => rateLimited(), "eyes-backup": () => streamOf(["نص"]) });
    const out = await s.llm.readImage(read);
    expect(out).toMatchObject({ text: "نص", model: "eyes-backup" });
  });
});

/** Two Ogg pages whose last sample count is `samples`. */
function ogg(samples: number): Uint8Array {
  const page = (count: number) => {
    const bytes = new Uint8Array(60);
    bytes.set([0x4f, 0x67, 0x67, 0x53]);
    new DataView(bytes.buffer).setBigInt64(6, BigInt(count), true);
    return bytes;
  };
  return new Uint8Array([...page(0), ...page(samples)]);
}

describe("transcribe (ADR-133 §3)", () => {
  function voice(result: { text: string; durationInSeconds?: number } | Error, key: string | undefined = "plat") {
    const events: UsageEvent[] = [];
    const llm = createLlm({
      models: {
        language: () => {
          throw new Error("unused");
        },
        embedding: () => {
          throw new Error("unused");
        },
        transcription: (modelId) =>
          new MockTranscriptionModelV4({
            modelId,
            doGenerate: async () => {
              if (result instanceof Error) throw result;
              return {
                segments: [],
                language: "ar",
                durationInSeconds: undefined,
                warnings: [],
                response: { timestamp: new Date(0), modelId },
                ...result,
              };
            },
          }),
      },
      credentials: { platformKey: async () => key, workspaceKey: async () => undefined },
      onUsage: async (e) => void events.push(e),
      retries: 0,
    });
    const run = (audio: Uint8Array) =>
      llm.transcribe({ audio, purpose: "inbox_audio", context: { workspaceId: "ws_1", mode: "live" } });
    return { events, run };
  }

  test("returns the words and records the length and its price", async () => {
    const v = voice({ text: " عايز أعرف ميعاد الكورس " });
    expect(await v.run(ogg(48_000 * 60))).toBe("عايز أعرف ميعاد الكورس");
    expect(v.events).toMatchObject([
      { kind: "audio_ms", audioMs: 60_000, costMicroUsd: 4_500, model: "gpt-transcribe", purpose: "inbox_audio" },
    ]);
  });

  test("the provider's own length wins", async () => {
    const v = voice({ text: "hi", durationInSeconds: 30 });
    await v.run(ogg(48_000 * 60));
    expect(v.events[0]).toMatchObject({ audioMs: 30_000, costMicroUsd: 2_250 });
  });

  test("a recording without speech is an empty string and still counted", async () => {
    const v = voice({ text: "" });
    expect(await v.run(ogg(48_000))).toBe("");
    expect(v.events).toHaveLength(1);
  });

  test("a provider failure has a code and no usage; no platform key says so", async () => {
    const down = voice(new Error("boom"));
    await expect(down.run(ogg(48))).rejects.toMatchObject({ code: "model_unavailable" });
    expect(down.events).toEqual([]);
    await expect(voice({ text: "x" }, "").run(ogg(48))).rejects.toMatchObject({ code: "model_not_configured" });
  });

  test("the length of a file that does not say is overstated from its size", () => {
    expect(audioDurationMs(new Uint8Array(4_000))).toBe(2_000);
  });
});
