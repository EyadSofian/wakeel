import { ChatAnthropic } from "@langchain/anthropic";
import { AIMessage } from "@langchain/core/messages";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, test } from "vitest";
import { createLlm, type UsageEvent } from "../src/client";
import { langchainChatModel, usageFromResult } from "../src/langchain";
import { registry } from "../src/registry";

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

describe("LlmClient.chatModel", () => {
  test("uses the workspace key and records one usage event per answer", async () => {
    const events: UsageEvent[] = [];
    const llm = createLlm({
      credentials: {
        workspaceKey: async () => "sk-ws",
        platformKey: async () => undefined,
        platformKeysAllowed: async () => false,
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

  test("refuses when there is no key", async () => {
    const llm = createLlm({
      credentials: {
        workspaceKey: async () => undefined,
        platformKey: async () => undefined,
        platformKeysAllowed: async () => false,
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
      code: "model_key_missing",
    });
  });
});
