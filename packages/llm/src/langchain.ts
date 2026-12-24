import { ChatAnthropic } from "@langchain/anthropic";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { LLMResult } from "@langchain/core/outputs";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { ChatOpenAI, ChatOpenAIResponses } from "@langchain/openai";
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
  /**
   * ADR-131: keep the fixed part of the system message cached for at least 12 hours. The fixed part
   * is everything before the system message's last content block. Ignored by a model without it.
   */
  promptCache?: "12h";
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
export function usageFromResult(
  output: LLMResult,
  lookup12h?: (responseId: string) => number | undefined,
): TokenUsage | undefined {
  const generation = output.generations[0]?.[0] as
    | { message?: { usage_metadata?: Record<string, unknown>; response_metadata?: Record<string, unknown> } }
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
  const written12h = lookup12h?.(String(generation?.message?.response_metadata?.["id"] ?? "")) ?? 0;
  return {
    inputTokens: Math.max(0, (u.input_tokens ?? 0) - cached - written),
    cachedInputTokens: cached,
    cacheWriteTokens: written,
    ...(written12h ? { cacheWrite12hTokens: Math.min(written, written12h) } : {}),
    outputTokens: u.output_tokens ?? 0,
    ...(u.output_token_details?.reasoning ? { reasoningTokens: u.output_token_details.reasoning } : {}),
  };
}

function usageCallback(onUsage: (usage: TokenUsage) => void, written: Written12h) {
  return BaseCallbackHandler.fromMethods({
    handleLLMEnd(output: LLMResult) {
      const usage = usageFromResult(output, (id) => {
        const tokens = written.get(id);
        written.delete(id);
        return tokens;
      });
      if (usage) onUsage(usage);
    },
  });
}

/** OpenAI's usage detail that LangChain drops: tokens written for 12 hours, by response id. */
type Written12h = Map<string, number>;

/**
 * ADR-131: OpenAI's Responses API with a 12-hour cache mark at the end of the fixed instructions.
 * The mark goes on the last content block before the changing tail (today's date), so tools and
 * instructions are read from the cache all day and a new date does not rewrite them. The text the
 * model reads is unchanged. A system message in one block has no fixed part and gets no mark.
 *
 * `completionWithRetry` is the one place every call passes, streamed or not. It is wrapped in the
 * constructor because its overloads cannot be overridden without losing their types.
 */
class CachedPrefixResponses extends ChatOpenAIResponses {
  constructor(fields: ConstructorParameters<typeof ChatOpenAIResponses>[0], written: Written12h) {
    super(fields);
    type Call = (request: { input?: unknown }, options?: unknown) => Promise<unknown>;
    const send = this.completionWithRetry.bind(this) as unknown as Call;
    const call: Call = async (request, options) => {
      const answer = await send(withCachedPrefix(request), options);
      if (typeof answer === "object" && answer !== null && Symbol.asyncIterator in answer)
        return noteStream(answer as AsyncIterable<{ response?: unknown }>, written);
      note(answer, written);
      return answer;
    };
    this.completionWithRetry = call as unknown as ChatOpenAIResponses["completionWithRetry"];
  }
}

function note(response: unknown, written: Written12h) {
  const r = response as
    | {
        id?: string;
        usage?: { input_tokens_details?: { cache_write_tokens_details?: { ttl_12h_tokens?: number } } } | null;
      }
    | undefined;
  const tokens = r?.usage?.input_tokens_details?.cache_write_tokens_details?.ttl_12h_tokens;
  if (r?.id && tokens) written.set(r.id, tokens);
}

/** Passes the events on as they come; the last one carries the usage. */
async function* noteStream(events: AsyncIterable<{ response?: unknown }>, written: Written12h) {
  for await (const event of events) {
    if (event.response) note(event.response, written);
    yield event;
  }
}

function withCachedPrefix<T extends { input?: unknown }>(request: T): T {
  if (!Array.isArray(request.input)) return request;
  const [system, ...rest] = request.input as { role?: string; content?: unknown }[];
  if ((system?.role !== "developer" && system?.role !== "system") || !Array.isArray(system.content)) return request;
  const at = system.content.length - 2;
  if (at < 0) return request;
  const content = system.content.map((block: object, i) =>
    i === at ? { ...block, prompt_cache_breakpoint: { mode: "explicit", ttl: "12h" } } : block,
  );
  return { ...request, input: [{ ...system, content }, ...rest] };
}

export function langchainChatModel(
  model: ModelEntry,
  credential: Credential,
  options: ChatModelOptions,
): BaseChatModel {
  if (model.kind !== "chat") throw new AppError("model_not_configured");
  const written: Written12h = new Map();
  const callbacks = [usageCallback(options.onUsage, written)];
  const temperature =
    model.capabilities.temperature && options.temperature !== undefined ? { temperature: options.temperature } : {};
  const effort = effortFor(model, options.reasoning);
  switch (model.provider) {
    case "openai": {
      const fields = {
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
      };
      const cached = options.promptCache === "12h" && model.capabilities.cache12h && !options.chatCompletions;
      return new ChatOpenAI({
        ...fields,
        ...(cached ? { responses: new CachedPrefixResponses(fields, written) } : {}),
      });
    }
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
