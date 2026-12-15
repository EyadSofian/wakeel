import { ChatAnthropic } from "@langchain/anthropic";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { LLMResult } from "@langchain/core/outputs";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI } from "@langchain/openai";
import { AppError } from "@wakeel/contracts";
import type { Credential } from "./adapters";
import type { ModelEntry, TokenUsage } from "./registry";

/**
 * LangChain chat models for the agent runtime (ADR-079). Like the AI SDK adapters, this is the only
 * place that knows a provider's LangChain class; callers ask `LlmClient.chatModel` by registry id.
 * Keys are the workspace's (BYOK) or the platform's, resolved per call; every answer records one
 * usage event through the callback below.
 */

export type ChatReasoning = "auto" | "none" | "low" | "medium" | "high";

export interface ChatModelOptions {
  /** `auto` sends nothing and keeps the provider's default. */
  reasoning: ChatReasoning;
  temperature?: number;
  /** Retries inside one call for 429, 5xx and network failures; fallbacks are the agent's. */
  maxRetries: number;
  /** OpenAI: use Chat Completions rather than the Responses API (no tools). */
  chatCompletions?: boolean;
  onUsage(usage: TokenUsage): void;
}

/** The effort the model accepts nearest to the one asked for; `null` sends none. */
function effortFor(model: ModelEntry, reasoning: ChatReasoning): string | null {
  if (reasoning === "auto") return null;
  const accepted = model.capabilities.reasoningEfforts;
  if (accepted.length === 0) return null;
  if (accepted.includes(reasoning)) return reasoning;
  // "none" on a model that cannot skip reasoning: its lightest effort.
  return reasoning === "none" ? (accepted[0] ?? null) : null;
}

/** Usage from LangChain's result, in the registry's names (cached input is billed apart). */
export function usageFromResult(output: LLMResult): TokenUsage | undefined {
  const generation = output.generations[0]?.[0] as
    | { message?: { usage_metadata?: Record<string, unknown> } }
    | undefined;
  const u = generation?.message?.usage_metadata as
    | {
        input_tokens?: number;
        output_tokens?: number;
        input_token_details?: { cache_read?: number; cache_creation?: number };
        output_token_details?: { reasoning?: number };
      }
    | undefined;
  if (!u) return undefined;
  const cached = u.input_token_details?.cache_read ?? 0;
  const written = u.input_token_details?.cache_creation ?? 0;
  return {
    inputTokens: Math.max(0, (u.input_tokens ?? 0) - cached - written),
    cachedInputTokens: cached,
    cacheWriteTokens: written,
    outputTokens: u.output_tokens ?? 0,
    ...(u.output_token_details?.reasoning ? { reasoningTokens: u.output_token_details.reasoning } : {}),
  };
}

function usageCallback(onUsage: (usage: TokenUsage) => void) {
  return BaseCallbackHandler.fromMethods({
    handleLLMEnd(output: LLMResult) {
      const usage = usageFromResult(output);
      if (usage) onUsage(usage);
    },
  });
}

export function langchainChatModel(
  model: ModelEntry,
  credential: Credential,
  options: ChatModelOptions,
): BaseChatModel {
  if (model.kind !== "chat") throw new AppError("model_not_configured");
  const callbacks = [usageCallback(options.onUsage)];
  const temperature =
    model.capabilities.temperature && options.temperature !== undefined ? { temperature: options.temperature } : {};
  const effort = effortFor(model, options.reasoning);
  switch (model.provider) {
    case "openai":
      return new ChatOpenAI({
        apiKey: credential.apiKey,
        model: model.providerModel,
        maxRetries: options.maxRetries,
        streamUsage: true,
        // The Responses API, not Chat Completions: newer models refuse function tools together with
        // reasoning on /v1/chat/completions (found live, 2026-12-11: "Function tools with
        // reasoning_effort are not supported for gpt-6.1-terra in /v1/chat/completions").
        useResponsesApi: !options.chatCompletions,
        // Nothing is kept on OpenAI's side between calls: the checkpointer holds the conversation.
        zdrEnabled: true,
        callbacks,
        ...temperature,
        ...(effort ? { reasoning: { effort: effort as "low" } } : {}),
      });
    case "anthropic":
      return new ChatAnthropic({
        apiKey: credential.apiKey,
        model: model.providerModel,
        maxRetries: options.maxRetries,
        maxTokens: Math.min(model.maxOutput, 16_000),
        callbacks,
        ...temperature,
      });
    case "google":
      return new ChatGoogleGenerativeAI({
        apiKey: credential.apiKey,
        model: model.providerModel,
        maxRetries: options.maxRetries,
        callbacks,
        ...temperature,
      });
    case "openai-compatible":
      // Its transport would bypass the SSRF guard; fail closed, as the AI SDK adapter does.
      throw new AppError("fetch_blocked", {
        host: credential.baseURL ? new URL(credential.baseURL).hostname : "unknown",
      });
    case "cohere":
    case "tei":
      throw new AppError("model_not_configured");
  }
}
