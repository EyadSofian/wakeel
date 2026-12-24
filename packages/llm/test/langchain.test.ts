import { ChatAnthropic } from "@langchain/anthropic";
import { AIMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, test } from "vitest";
import { createLlm, type UsageEvent } from "../src/client";
import { langchainChatModel, usageFromResult } from "../src/langchain";
import { registry, type TokenUsage } from "../src/registry";

const key = { apiKey: "sk-test", source: "workspace" as const };
const noop = () => undefined;

describe("langchainChatModel", () => {
  test("builds the provider's class with the key and no retries beyond the asked number", () => {
    const gpt = langchainChatModel(registry.get("gpt-6.1-terra"), key, {
      reasoning: "low",
      temperature: 0.2,
      maxRetries: 2,
      onUsage: noop,
    });
    expect(gpt).toBeInstanceOf(ChatOpenAI);
    const o = gpt as ChatOpenAI;
    expect(o.model).toBe("gpt-6.1-terra");
    expect(o.reasoning).toEqual({ effort: "low" });
    // GPT-6 takes only its default temperature.
    expect(o.temperature).toBeUndefined();
    // Agents call tools: the Responses API (terra refuses tools with reasoning on Chat Completions),
    // and nothing is stored at OpenAI between calls.
    expect(o.useResponsesApi).toBe(true);
    expect(o.zdrEnabled).toBe(true);
    const architect = langchainChatModel(registry.get("gpt-6.1-terra"), key, {
      reasoning: "low",
      maxRetries: 2,
      chatCompletions: true,
      onUsage: noop,
    }) as ChatOpenAI;
    expect(architect.useResponsesApi).toBe(false);

    const claude = langchainChatModel(registry.get("claude-sonnet-5-5"), key, {
      reasoning: "auto",
      temperature: 0.3,
      maxRetries: 1,
      onUsage: noop,
    });
    expect(claude).toBeInstanceOf(ChatAnthropic);
    expect((claude as ChatAnthropic).temperature).toBe(0.3);

    const gpt4 = langchainChatModel(registry.get("gpt-4.1-mini"), key, {
      reasoning: "high",
      maxRetries: 1,
      onUsage: noop,
    }) as ChatOpenAI;
    // A model without reasoning efforts is sent none.
    expect(gpt4.reasoning).toBeUndefined();
  });

  test("maps 'none' to the lightest effort on a model that must reason", () => {
    const sol = langchainChatModel(registry.get("gpt-6.1-sol"), key, {
      reasoning: "none",
      maxRetries: 0,
      onUsage: noop,
    }) as ChatOpenAI;
    expect(sol.reasoning).toEqual({ effort: "low" });
    const terra = langchainChatModel(registry.get("gpt-6.1-terra"), key, {
      reasoning: "auto",
      maxRetries: 0,
      onUsage: noop,
    }) as ChatOpenAI;
    expect(terra.reasoning).toBeUndefined();
  });

  test("builds Google models and refuses embeddings and unguarded endpoints", () => {
    const entry = {
      ...registry.get("gpt-4.1"),
      id: "gemini",
      provider: "google" as const,
      providerModel: "gemini-3-pro",
    };
    expect(langchainChatModel(entry, key, { reasoning: "auto", maxRetries: 0, onUsage: noop })).toBeInstanceOf(
      ChatGoogleGenerativeAI,
    );
    expect(() =>
      langchainChatModel(registry.get("text-embedding-3-large"), key, {
        reasoning: "auto",
        maxRetries: 0,
        onUsage: noop,
      }),
    ).toThrow();
    const compatible = { ...registry.get("gpt-4.1"), provider: "openai-compatible" as const };
    expect(() =>
      langchainChatModel(
        compatible,
        { ...key, baseURL: "https://llm.example.com/v1" },
        { reasoning: "auto", maxRetries: 0, onUsage: noop },
      ),
    ).toThrow(expect.objectContaining({ code: "fetch_blocked" }));
    const tei = { ...registry.get("gpt-4.1"), provider: "tei" as const };
    expect(() => langchainChatModel(tei, key, { reasoning: "auto", maxRetries: 0, onUsage: noop })).toThrow(
      expect.objectContaining({ code: "model_not_configured" }),
    );
  });
});

describe("usageFromResult", () => {
  test("separates cached and written input from input billed at the full price", () => {
    const message = new AIMessage({
      content: "hi",
      usage_metadata: {
        input_tokens: 1000,
        output_tokens: 50,
        total_tokens: 1050,
        input_token_details: { cache_read: 700, cache_creation: 100 },
        output_token_details: { reasoning: 20 },
      },
    });
    expect(usageFromResult({ generations: [[{ text: "hi", message } as never]] })).toEqual({
      inputTokens: 200,
      cachedInputTokens: 700,
      cacheWriteTokens: 100,
      outputTokens: 50,
      reasoningTokens: 20,
    });
    expect(usageFromResult({ generations: [[]] })).toBeUndefined();
  });
});

/** The body one call sends to OpenAI, and the usage reported for the answer below. */
async function sent(options: { promptCache?: "12h"; model?: string; stream?: boolean; system: SystemMessage }) {
  const bodies: Record<string, unknown>[] = [];
  const usages: TokenUsage[] = [];
  const model = langchainChatModel(registry.get(options.model ?? "gpt-6.1-terra"), key, {
    reasoning: "low",
    maxRetries: 0,
    ...(options.promptCache ? { promptCache: options.promptCache } : {}),
    onUsage: (u) => usages.push(u),
  }) as ChatOpenAI;
  const create = async (body: Record<string, unknown>) => {
    bodies.push(body);
    const response = {
      id: "resp_1",
      model: "gpt-6.1-terra",
      status: "completed",
      output: [
        {
          type: "message",
          id: "msg_1",
          role: "assistant",
          content: [{ type: "output_text", text: "ok", annotations: [] }],
        },
      ],
      output_text: "ok",
      usage: {
        input_tokens: 10_000,
        output_tokens: 50,
        total_tokens: 10_050,
        input_tokens_details: {
          cached_tokens: 0,
          cache_write_tokens: 9_900,
          cache_write_tokens_details: { ttl_30m_tokens: 1_000, ttl_12h_tokens: 8_900 },
        },
        output_tokens_details: { reasoning_tokens: 0 },
      },
    };
    if (!body["stream"]) return response;
    return (async function* () {
      yield { type: "response.created", response: { ...response, usage: null } };
      yield { type: "response.output_text.delta", delta: "ok", content_index: 0 };
      yield { type: "response.completed", response };
    })();
  };
  // Agents bind their tools, which rebuilds the model: the cache mark has to survive that.
  const bound = model.withConfig({ tools: [] }) as ChatOpenAI;
  const responses = (bound as unknown as { responses: { client: unknown; _getClientOptions: () => object } }).responses;
  responses._getClientOptions = () => ({});
  responses.client = { responses: { create } };
  const messages = [options.system, new HumanMessage("سؤال")];
  if (options.stream) for await (const _ of await bound.stream(messages));
  else await bound.invoke(messages);
  return { body: bodies[0] as { input: { role: string; content: unknown }[] }, usages };
}

const twoPart = () =>
  new SystemMessage({
    content: [
      { type: "text", text: "Fixed instructions.\n\n" },
      { type: "text", text: "Today is 2026-12-24 (UTC)." },
    ],
  });

describe("the 12-hour prompt cache (ADR-131)", () => {
  test("marks the end of the fixed instructions, before the part that changes, and changes no text", async () => {
    const { body } = await sent({ promptCache: "12h", system: twoPart() });
    expect(body.input[0]).toMatchObject({
      role: "developer",
      content: [
        {
          type: "input_text",
          text: "Fixed instructions.\n\n",
          prompt_cache_breakpoint: { mode: "explicit", ttl: "12h" },
        },
        { type: "input_text", text: "Today is 2026-12-24 (UTC)." },
      ],
    });
    expect(JSON.stringify(body).match(/prompt_cache_breakpoint/g)).toHaveLength(1);
  });

  test("sends no mark when it is not asked for, the model has no 12-hour cache, or nothing is fixed", async () => {
    const plain = await sent({ system: twoPart() });
    expect(JSON.stringify(plain.body)).not.toContain("prompt_cache_breakpoint");
    const old = await sent({ promptCache: "12h", model: "gpt-4.1", system: twoPart() });
    expect(JSON.stringify(old.body)).not.toContain("prompt_cache_breakpoint");
    const single = await sent({ promptCache: "12h", system: new SystemMessage("One changing prompt.") });
    expect(JSON.stringify(single.body)).not.toContain("prompt_cache_breakpoint");
  });

  test.each([false, true])("reports the tokens written for 12 hours apart (streamed: %s)", async (stream) => {
    const { usages } = await sent({ promptCache: "12h", stream, system: twoPart() });
    expect(usages).toEqual([
      {
        inputTokens: 100,
        cachedInputTokens: 0,
        cacheWriteTokens: 9_900,
        cacheWrite12hTokens: 8_900,
        outputTokens: 50,
      },
    ]);
  });
});

describe("LlmClient.chatModel", () => {
  test("uses the workspace key and records one usage event per answer", async () => {
    const events: UsageEvent[] = [];
    const llm = createLlm({
      credentials: {
        workspaceKey: async () => "sk-ws",
        platformKey: async () => undefined,
      },
      onUsage: async (e) => {
        events.push(e);
      },
    });
    const model = (await llm.chatModel({
      model: "gpt-6.1-terra",
      reasoning: "auto",
      purpose: "agent",
      context: { workspaceId: "ws_1", mode: "emulator", botId: "bot_1" },
    })) as ChatOpenAI;
    expect(model).toBeInstanceOf(ChatOpenAI);
    const handler = (model.callbacks as { handleLLMEnd?: (o: unknown) => unknown }[])[0];
    await handler?.handleLLMEnd?.({
      generations: [
        [
          {
            text: "x",
            message: new AIMessage({
              content: "x",
              usage_metadata: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
            }),
          },
        ],
      ],
    });
    await new Promise((r) => setImmediate(r));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "llm_tokens",
      model: "gpt-6.1-terra",
      keySource: "workspace",
      purpose: "agent",
      mode: "emulator",
    });
  });

  test("refuses when neither the platform nor the workspace has a key", async () => {
    const llm = createLlm({
      credentials: {
        workspaceKey: async () => undefined,
        platformKey: async () => undefined,
      },
      onUsage: async () => undefined,
    });
    await expect(
      llm.chatModel({
        model: "claude-haiku-5-5",
        reasoning: "auto",
        purpose: "agent",
        context: { workspaceId: "ws_1", mode: "live" },
      }),
    ).rejects.toMatchObject({
      code: "model_unavailable_platform",
    });
  });
});
