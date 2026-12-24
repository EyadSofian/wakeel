import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AppError } from "@wakeel/contracts";
import {
  APICallError,
  embedMany,
  generateImage,
  type LanguageModelUsage,
  NoTranscriptGeneratedError,
  streamText,
  transcribe,
} from "ai";
import { z } from "zod";
import { aiSdkModels, type Credential, type ModelFactory } from "./adapters";
import { audioDurationMs } from "./audio";
import { type ChatReasoning, langchainChatModel } from "./langchain";
import { costMicroUsd, type ModelEntry, type Registry, registry as shippedRegistry, type TokenUsage } from "./registry";

/**
 * The model layer's client (ADR-010, task 6.1): `stream` and `embed` over the AI SDK, with the key
 * resolved per call (platform keys first, ADR-088), retries with backoff for retryable failures, the registry's fallback
 * models, and one usage event per successful call. `generateObject` and `rerank` arrive with the
 * tasks that first need them (6.7, 8.6).
 */

export type UsageMode = "live" | "emulator" | "eval";

export interface CallContext {
  workspaceId: string;
  /** Emulator and eval calls are recorded with their mode and never billed (CLAUDE.md §9). */
  mode: UsageMode;
  botId?: string;
  conversationId?: string;
  turnId?: string;
}

export interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

export interface StreamRequest {
  model: string;
  /** Fixed platform text only; end-user, KB and tool text go in `messages` (CLAUDE.md §9). */
  system: string;
  messages: LlmMessage[];
  stop?: string[];
  /** 0–2; the provider's default when absent. */
  temperature?: number;
  maxOutputTokens?: number;
  /** How long a reasoning model thinks first (ADR-058); unset sends the provider's default. */
  reasoning?: ReasoningEffort;
  signal?: AbortSignal;
  /** What the call is for, for the usage record and the trace ("autonomy", "handoff_summary", …). */
  purpose: string;
  context: CallContext;
}

export interface StreamResult {
  text: string;
  finishReason: string;
  /** The model that answered: the requested one, or a fallback. */
  model: string;
  usage: TokenUsage;
  costMicroUsd: number;
  /** The effort asked for and the one sent (`null`: the model takes none); absent when none was asked. */
  reasoning?: { requested: ReasoningEffort; sent: string | null };
}

export type ReasoningEffort = "none" | "low" | "medium" | "high";
const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

/**
 * The accepted effort nearest to the one asked for (ADR-058 §2): the same if accepted, else the
 * closest by order, preferring the lower one on a tie, because the node asked to think less.
 * `null` when the model accepts none.
 */
export function nearestEffort(accepted: readonly string[], requested: ReasoningEffort): string | null {
  if (accepted.length === 0) return null;
  if (accepted.includes(requested)) return requested;
  const at = (e: string) => EFFORT_ORDER.indexOf(e);
  const want = at(requested);
  let best: string | null = null;
  for (const e of accepted) {
    if (at(e) < 0) continue;
    if (best === null || Math.abs(at(e) - want) < Math.abs(at(best) - want)) best = e;
  }
  return best;
}

/** The provider option that carries an effort; providers without a mapping get nothing. */
function reasoningOptions(
  model: ModelEntry,
  effort: string | null,
): Record<string, Record<string, string>> | undefined {
  if (effort === null) return undefined;
  if (model.provider === "openai") return { openai: { reasoningEffort: effort } };
  return undefined;
}

export interface StreamHandle {
  textStream: AsyncIterable<string>;
  result: Promise<StreamResult>;
}

export interface EmbedRequest {
  model: string;
  values: string[];
  purpose: string;
  context: CallContext;
}

/** One image, read by a vision model (ADR-040: the OCR tier). No streaming: the page is one unit. */
export interface ReadImageRequest {
  model: string;
  /** Fixed platform text only; the image and anything taken from it are user content. */
  system: string;
  instruction: string;
  image: Uint8Array;
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  maxOutputTokens?: number;
  purpose: string;
  context: CallContext;
}

/** ADR-120 §2: one image on the platform's key for the chosen provider. */
export interface GenerateImageRequest {
  provider: ImageProvider;
  prompt: string;
  size: `${number}x${number}`;
  purpose: string;
  context: CallContext;
  signal?: AbortSignal;
}

/** ADR-133 §3: one recording turned into text, on the platform's key. */
export interface TranscribeRequest {
  audio: Uint8Array;
  purpose: string;
  context: CallContext;
  signal?: AbortSignal;
}

export interface GeneratedImage {
  image: Uint8Array;
  mediaType: string;
  model: string;
  costMicroUsd: number;
}

export interface UsageEvent {
  kind: "llm_tokens" | "embedding_tokens" | "rerank_units" | "images" | "audio_ms";
  /** `audio_ms`: how long the recording was. */
  audioMs?: number;
  rerankUnits?: number;
  /** `images`: how many images the call made. */
  images?: number;
  workspaceId: string;
  mode: UsageMode;
  botId?: string;
  conversationId?: string;
  turnId?: string;
  model: string;
  provider: ModelEntry["provider"];
  keySource: Credential["source"];
  purpose: string;
  usage: TokenUsage;
  costMicroUsd: number;
}

/**
 * Where keys come from (ADR-088 §3.2): Wakeelk's own key for the provider first; the workspace's own
 * key only for a provider the platform does not offer (a self-hosted or `openai-compatible`
 * endpoint the customer runs). Customers never need a key for a model the platform sells.
 */
export interface CredentialSource {
  /** The platform's key for the provider, from deployment configuration; undefined when not offered. */
  platformKey(provider: ModelEntry["provider"]): Promise<Omit<Credential, "source"> | string | undefined>;
  workspaceKey(
    workspaceId: string,
    provider: ModelEntry["provider"],
  ): Promise<Omit<Credential, "source"> | string | undefined>;
}

/** Which models the workspace's plan offers (ADR-088 §3.3). */
export interface PlanModels {
  allowsModel(workspaceId: string, modelId: string): Promise<boolean>;
}

export interface LlmDeps {
  onError?(provider: string): void;
  registry?: Registry;
  models?: ModelFactory;
  credentials: CredentialSource;
  /** Absent: every model is allowed (tests, and deployments without plans). */
  plan?: PlanModels;
  /** Writes the usage event (usage_events); a failure is the caller's to log, not to fail the call. */
  onUsage(event: UsageEvent): Promise<void>;
  sleep?(ms: number): Promise<void>;
  /** [0, 1); backoff jitter. */
  random?(): number;
  /** Retries per model after the first attempt (default 2). */
  retries?: number;
  /** Tenant-defined endpoints must use egress. The default transport accepts only fixed providers. */
  rerankFetch?(request: RerankHttpRequest): Promise<{ status: number; body: unknown }>;
  /** Timers for the silent-stream watchdog; tests pass ones they fire by hand. */
  timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(handle: unknown): void };
}

/**
 * A provider stream that sends nothing at all (no text, no reasoning, no metadata) for this long is
 * abandoned and retried. It is not a limit on writing: every part the provider sends resets it, so a
 * long reply is never cut. Without it a frozen connection waited out Node's 300 s body timeout
 * (seen in the Engosoft pilot: calls of 303 s and 905 s that wrote about 100 tokens). The slowest
 * healthy short call in that pilot took 8.8 s end to end.
 */
export const STREAM_SILENCE_MS = 30_000;

/** The provider went silent mid-call; retried like a network failure while no text has been shown. */
class StreamSilentError extends Error {
  constructor() {
    super(`the provider sent nothing for ${STREAM_SILENCE_MS / 1000} s`);
    this.name = "StreamSilentError";
  }
}

export interface RerankHttpRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  context: CallContext;
  tenantUrl: boolean;
}

export interface RerankRequest {
  model: string;
  query: string;
  documents: string[];
  purpose: string;
  context: CallContext;
}

export interface ChatModelRequest {
  model: string;
  reasoning: ChatReasoning;
  temperature?: number;
  /**
   * OpenAI only: call Chat Completions instead of the Responses API. For callers that use no tools
   * (the Architect's one structured answer); agents with tools must use the Responses API.
   */
  chatCompletions?: boolean;
  /** ADR-131: keep the fixed instructions cached for 12 hours, for agents that answer all day. */
  promptCache?: "12h";
  purpose: string;
  context: CallContext;
}

export interface LlmClient {
  /**
   * A LangChain chat model for the agent runtime (ADR-079), with the workspace's key and a usage
   * event per answer. Fallback models are the agent's own (its spec), so none are added here.
   */
  chatModel(request: ChatModelRequest): Promise<BaseChatModel>;
  stream(request: StreamRequest): StreamHandle;
  embed(request: EmbedRequest): Promise<{ embeddings: number[][]; model: string; usage: TokenUsage }>;
  readImage(request: ReadImageRequest): Promise<StreamResult>;
  rerank(request: RerankRequest): Promise<{ index: number; score: number }[]>;
  generateImage(request: GenerateImageRequest): Promise<GeneratedImage>;
  /** The words spoken; an empty string when the recording has none. */
  transcribe(request: TranscribeRequest): Promise<string>;
}

const BASE_BACKOFF_MS = 500;

export type ImageProvider = "openai" | "google";

/**
 * The image model per provider and its list price per image at the default quality and size, in
 * micro-USD. Prices are the providers' published rates as of 2026-12; check them before billing.
 */
export const IMAGE_MODELS: Record<ImageProvider, { model: string; costMicroUsd: number }> = {
  openai: { model: "gpt-image-2", costMicroUsd: 40_000 },
  google: { model: "gemini-2.5-flash-image", costMicroUsd: 39_000 },
};

/**
 * The speech-to-text model and its price per minute in micro-USD ($0.0045, OpenAI's list price on
 * 2026-12-25: developers.openai.com/api/docs/models/gpt-transcribe). Older names such as `whisper-1`
 * shut down on 2027-02-26.
 */
export const TRANSCRIBE_MODEL = { model: "gpt-transcribe", costMicroUsdPerMinute: 4_500 } as const;

/** Gemini image models take an aspect ratio, not pixel sizes. */
function aspectOf(size: string): `${number}:${number}` {
  return size === "1024x1536" ? "2:3" : size === "1536x1024" ? "3:2" : "1:1";
}

export function createLlm(deps: LlmDeps): LlmClient {
  const registry = deps.registry ?? shippedRegistry;
  const models = deps.models ?? aiSdkModels;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  const retries = deps.retries ?? 2;
  const timers = deps.timers ?? {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };

  async function credential(workspaceId: string, provider: ModelEntry["provider"]): Promise<Credential> {
    const platform = await deps.credentials.platformKey(provider);
    if (platform) return withSource(platform, "platform");
    const own = await deps.credentials.workspaceKey(workspaceId, provider);
    if (own) return withSource(own, "workspace");
    // The operator's failure, not the customer's: the fix never asks them for a key.
    throw new AppError("model_unavailable_platform", { provider });
  }

  /**
   * Refuses a model above the workspace's plan before anything is sent (ADR-088 §3.3). Only the
   * requested model is checked: the registry's fallbacks are the platform's failover.
   */
  async function assertInPlan(workspaceId: string, modelId: string): Promise<void> {
    if (deps.plan && !(await deps.plan.allowsModel(workspaceId, modelId)))
      throw new AppError("model_not_in_plan", { model: modelId });
  }

  /**
   * Tries the model, then its fallbacks in order. Each model gets `retries` more attempts when the
   * failure is retryable (429, 5xx, timeouts), waiting 500 ms, 1 s, 2 s … with ±20% jitter. A failure
   * that is not retryable (a rejected key, a bad request) stops at once.
   */
  async function withFallback<T>(
    workspaceId: string,
    modelId: string,
    attempt: (model: ModelEntry) => Promise<T>,
  ): Promise<T> {
    const first = registry.get(modelId);
    await assertInPlan(workspaceId, first.id);
    const chain = [first, ...first.fallback.map((id) => registry.get(id))];
    let last: unknown;
    for (const model of chain) {
      for (let n = 0; n <= retries; n++) {
        try {
          return await attempt(model);
        } catch (error) {
          deps.onError?.(model.provider);
          last = error;
          if (error instanceof AppError) throw error;
          if (isAuthFailure(error))
            throw new AppError("model_auth_failed", { provider: model.provider }, { cause: error });
          if (!isRetryable(error)) throw new AppError("model_unavailable", { model: model.id }, { cause: error });
          if (n < retries) await sleep(Math.round(BASE_BACKOFF_MS * 2 ** n * (0.8 + random() * 0.4)));
        }
      }
    }
    throw new AppError("model_unavailable", { model: first.id }, { cause: last });
  }

  async function record(
    kind: UsageEvent["kind"],
    request: { purpose: string; context: CallContext },
    model: ModelEntry,
    source: Credential["source"],
    usage: TokenUsage,
  ) {
    const cost = costMicroUsd(model, usage);
    await deps.onUsage({
      kind,
      ...request.context,
      model: model.id,
      provider: model.provider,
      keySource: source,
      purpose: request.purpose,
      usage,
      costMicroUsd: cost,
    });
    return cost;
  }

  return {
    async transcribe(request) {
      const found = await deps.credentials.platformKey("openai");
      const platform = found ? withSource(found, "platform") : undefined;
      if (!platform?.apiKey) throw new AppError("model_not_configured");
      const factory = deps.models?.transcription ? deps.models : aiSdkModels;
      let text = "";
      let seconds: number | undefined;
      try {
        const out = await transcribe({
          model: (factory.transcription as NonNullable<ModelFactory["transcription"]>)(
            TRANSCRIBE_MODEL.model,
            platform,
          ),
          audio: request.audio,
          providerOptions: { openai: { responseFormat: "json" } },
          maxRetries: retries,
          ...(request.signal ? { abortSignal: request.signal } : {}),
        });
        text = out.text.trim();
        seconds = out.durationInSeconds;
      } catch (err) {
        // The SDK's word for a recording without speech; the provider still charges for it.
        if (!NoTranscriptGeneratedError.isInstance(err)) {
          deps.onError?.("openai");
          throw new AppError("model_unavailable", { model: TRANSCRIBE_MODEL.model }, { cause: err });
        }
      }
      const audioMs = seconds ? Math.ceil(seconds * 1000) : audioDurationMs(request.audio);
      await deps.onUsage({
        kind: "audio_ms",
        audioMs,
        ...request.context,
        model: TRANSCRIBE_MODEL.model,
        provider: "openai",
        keySource: "platform",
        purpose: request.purpose,
        usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        costMicroUsd: Math.ceil((audioMs / 60_000) * TRANSCRIBE_MODEL.costMicroUsdPerMinute),
      });
      return text;
    },
    async generateImage(request) {
      const entry = IMAGE_MODELS[request.provider];
      const found = await deps.credentials.platformKey(request.provider);
      // Images use the platform's key only (ADR-088): there is no workspace image key to fall back to.
      const platform = found ? withSource(found, "platform") : undefined;
      if (!platform?.apiKey) throw new AppError("model_not_configured");
      const factory = deps.models?.image ? deps.models : aiSdkModels;
      let file: { uint8Array: Uint8Array; mediaType: string };
      try {
        const out = await generateImage({
          model: (factory.image as NonNullable<ModelFactory["image"]>)(request.provider, entry.model, platform),
          prompt: request.prompt,
          n: 1,
          ...(request.provider === "openai" ? { size: request.size } : { aspectRatio: aspectOf(request.size) }),
          maxRetries: retries,
          ...(request.signal ? { abortSignal: request.signal } : {}),
        });
        file = out.image;
      } catch (err) {
        deps.onError?.(request.provider);
        throw new AppError("image_generation_failed", {}, { cause: err });
      }
      await deps.onUsage({
        kind: "images",
        images: 1,
        ...request.context,
        model: entry.model,
        provider: request.provider,
        keySource: "platform",
        purpose: request.purpose,
        usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        costMicroUsd: entry.costMicroUsd,
      });
      return {
        image: file.uint8Array,
        mediaType: file.mediaType,
        model: entry.model,
        costMicroUsd: entry.costMicroUsd,
      };
    },
    async chatModel(request) {
      const model = registry.get(request.model);
      await assertInPlan(request.context.workspaceId, model.id);
      const cred = await credential(request.context.workspaceId, model.provider);
      return langchainChatModel(model, cred, {
        reasoning: request.reasoning,
        ...(request.temperature === undefined ? {} : { temperature: request.temperature }),
        ...(request.chatCompletions ? { chatCompletions: true } : {}),
        ...(request.promptCache ? { promptCache: request.promptCache } : {}),
        maxRetries: retries,
        onUsage: (usage) => {
          void record("llm_tokens", request, model, cred.source, usage).catch(() => undefined);
        },
      });
    },
    async rerank(request) {
      const model = registry.get(request.model);
      if (model.kind !== "rerank" || !["tei", "cohere"].includes(model.provider))
        throw new AppError("model_not_configured");
      if (!request.query.trim() || !request.documents.length || request.documents.length > 30)
        throw new AppError("validation_failed");
      await assertInPlan(request.context.workspaceId, model.id);
      const cred = await credential(request.context.workspaceId, model.provider);
      const tei = model.provider === "tei";
      if (tei && !cred.baseURL) throw new AppError("model_not_configured");
      const http: RerankHttpRequest = {
        url: tei
          ? new URL("rerank", `${cred.baseURL?.replace(/\/$/, "")}/`).toString()
          : "https://api.cohere.com/v2/rerank",
        headers: { "content-type": "application/json", authorization: `Bearer ${cred.apiKey}` },
        body: tei
          ? { query: request.query, texts: request.documents, raw_scores: true }
          : {
              model: model.providerModel,
              query: request.query,
              documents: request.documents,
              top_n: request.documents.length,
            },
        context: request.context,
        tenantUrl: tei,
      };
      const send = async (): Promise<{ status: number; body: unknown }> => {
        try {
          if (deps.rerankFetch) return await deps.rerankFetch(http);
          if (http.tenantUrl) throw new AppError("fetch_blocked");
          const res = await fetch(http.url, {
            method: "POST",
            headers: http.headers,
            body: JSON.stringify(http.body),
            signal: AbortSignal.timeout(15_000),
          });
          return { status: res.status, body: await res.json() };
        } catch (error) {
          if (error instanceof AppError) throw error;
          throw new AppError("model_unavailable", { model: model.id });
        }
      };
      // §7: retries with jittered backoff on 429, 5xx and an unreachable reranker. A refused address
      // or a rejected key is final. A reranker busy under load used to fail the whole search.
      let response: { status: number; body: unknown } | undefined;
      for (let n = 0; n <= retries; n++) {
        let busy = false;
        try {
          response = await send();
          busy = response.status === 429 || response.status >= 500;
        } catch (error) {
          if (!(error instanceof AppError && error.code === "model_unavailable")) throw error;
          busy = true;
        }
        if (!busy) break;
        deps.onError?.(model.provider);
        response = undefined;
        if (n < retries) await sleep(Math.round(BASE_BACKOFF_MS * 2 ** n * (0.8 + random() * 0.4)));
      }
      if (!response) throw new AppError("model_unavailable", { model: model.id });
      if (response.status === 401 || response.status === 403)
        throw new AppError("model_auth_failed", { provider: model.provider });
      if (response.status !== 200) throw new AppError("model_unavailable", { model: model.id });
      const schema = z.array(z.object({ index: z.number().int().nonnegative(), score: z.number().finite() }));
      const cohere = z.object({
        results: z.array(z.object({ index: z.number().int().nonnegative(), relevance_score: z.number().finite() })),
      });
      const parsed = tei ? schema.safeParse(response.body) : cohere.safeParse(response.body);
      if (!parsed.success) throw new AppError("model_unavailable", { model: model.id });
      const rows = Array.isArray(parsed.data)
        ? parsed.data
        : parsed.data.results.map((r) => ({ index: r.index, score: r.relevance_score }));
      if (
        rows.length !== request.documents.length ||
        new Set(rows.map((r) => r.index)).size !== rows.length ||
        rows.some((r) => r.index >= request.documents.length)
      )
        throw new AppError("model_unavailable", { model: model.id });
      await deps.onUsage({
        kind: "rerank_units",
        rerankUnits: request.documents.length,
        ...request.context,
        model: model.id,
        provider: model.provider,
        keySource: cred.source,
        purpose: request.purpose,
        usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 },
        costMicroUsd: 0,
      });
      return rows;
    },
    stream(request) {
      // Text is handed to the caller as it arrives. Retries and fallbacks happen only before the first
      // chunk; after that a failure ends the stream, since the caller has already shown part of it.
      let push: (chunk: string) => void = () => {};
      let end: (error?: unknown) => void = () => {};
      const queue: string[] = [];
      let done = false;
      let failure: unknown;
      let wake: (() => void) | undefined;
      push = (chunk) => {
        queue.push(chunk);
        wake?.();
      };
      end = (error) => {
        done = true;
        failure = error;
        wake?.();
      };

      const result = withFallback(request.context.workspaceId, request.model, async (model) => {
        const cred = await credential(request.context.workspaceId, model.provider);
        // The silent-stream watchdog: re-armed on every part, it cancels the request when it fires.
        const silence = new AbortController();
        let rejectSilent: (error: unknown) => void = () => {};
        const silent = new Promise<never>((_, reject) => {
          rejectSilent = reject;
        });
        silent.catch(() => undefined);
        let watchdog: unknown;
        const rearm = () => {
          if (watchdog !== undefined) timers.clearTimeout(watchdog);
          watchdog = timers.setTimeout(() => {
            const error = new StreamSilentError();
            rejectSilent(error);
            silence.abort(error);
          }, STREAM_SILENCE_MS);
        };
        const abortSignal = request.signal ? AbortSignal.any([request.signal, silence.signal]) : silence.signal;
        // Mapped per model, so a fallback with other accepted values still gets a valid effort.
        const accepted = request.reasoning
          ? nearestEffort(model.capabilities.reasoningEfforts, request.reasoning)
          : null;
        const sentEffort = reasoningOptions(model, accepted) ? accepted : null;
        const providerOptions = reasoningOptions(model, sentEffort);
        const run = streamText({
          // The SDK otherwise logs raw provider exceptions, which may carry secrets or prompt text.
          // fullStream below still delivers the failure to our problem/trace boundary.
          onError: () => {},
          model: models.language(model, cred),
          system: request.system,
          messages: request.messages,
          maxRetries: 0,
          // Left out for models whose provider rejects them, rather than failing every call.
          ...(request.stop && model.capabilities.stopSequences ? { stopSequences: request.stop } : {}),
          ...(request.temperature !== undefined && model.capabilities.temperature
            ? { temperature: request.temperature }
            : {}),
          ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
          ...(providerOptions ? { providerOptions } : {}),
          abortSignal,
        });
        const parts = run.fullStream[Symbol.asyncIterator]();
        let started = false;
        try {
          for (;;) {
            rearm();
            const next = await Promise.race([parts.next(), silent]);
            if (next.done) break;
            const part = next.value;
            if (part.type === "error") throw part.error;
            if (part.type === "text-delta") {
              started = true;
              push(part.text);
            }
          }
        } catch (error) {
          // Text already reached the caller: another attempt would repeat it, so the call ends here.
          if (started) throw new AppError("model_unavailable", { model: model.id }, { cause: error });
          throw silence.signal.aborted && !request.signal?.aborted ? new StreamSilentError() : error;
        } finally {
          if (watchdog !== undefined) timers.clearTimeout(watchdog);
        }
        const usage = toTokenUsage(await run.usage);
        const cost = await record("llm_tokens", request, model, cred.source, usage);
        return {
          text: await run.text,
          finishReason: await run.finishReason,
          model: model.id,
          usage,
          costMicroUsd: cost,
          ...(request.reasoning ? { reasoning: { requested: request.reasoning, sent: sentEffort } } : {}),
        } satisfies StreamResult;
      }).then(
        (r) => {
          end();
          return r;
        },
        (error: unknown) => {
          end(error);
          throw error;
        },
      );
      result.catch(() => undefined);

      const textStream: AsyncIterable<string> = {
        async *[Symbol.asyncIterator]() {
          for (;;) {
            if (queue.length > 0) {
              yield queue.shift() as string;
              continue;
            }
            if (done) {
              if (failure) throw failure;
              return;
            }
            await new Promise<void>((r) => {
              wake = r;
            });
            wake = undefined;
          }
        },
      };
      return { textStream, result };
    },

    async readImage(request) {
      return withFallback(request.context.workspaceId, request.model, async (model) => {
        if (!model.capabilities.vision) throw new AppError("model_lacks_vision", { model: model.id });
        const cred = await credential(request.context.workspaceId, model.provider);
        const run = streamText({
          // Provider errors are mapped by withFallback; never let the SDK print raw request data.
          onError: () => {},
          model: models.language(model, cred),
          system: request.system,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: request.instruction },
                { type: "image", image: request.image, mediaType: request.mediaType },
              ],
            },
          ],
          maxRetries: 0,
          ...(request.maxOutputTokens ? { maxOutputTokens: request.maxOutputTokens } : {}),
        });
        // Consume the stream so a provider error surfaces here and the retry policy applies.
        for await (const part of run.fullStream) if (part.type === "error") throw part.error;
        const usage = toTokenUsage(await run.usage);
        const cost = await record("llm_tokens", request, model, cred.source, usage);
        return {
          text: await run.text,
          finishReason: await run.finishReason,
          model: model.id,
          usage,
          costMicroUsd: cost,
        } satisfies StreamResult;
      });
    },

    async embed(request) {
      return withFallback(request.context.workspaceId, request.model, async (model) => {
        const cred = await credential(request.context.workspaceId, model.provider);
        const out = await embedMany({ model: models.embedding(model, cred), values: request.values, maxRetries: 0 });
        const usage: TokenUsage = {
          inputTokens: out.usage.tokens,
          cachedInputTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 0,
        };
        await record("embedding_tokens", request, model, cred.source, usage);
        return { embeddings: out.embeddings, model: model.id, usage };
      });
    },
  };
}

function withSource(key: Omit<Credential, "source"> | string, source: Credential["source"]): Credential {
  return typeof key === "string" ? { apiKey: key, source } : { ...key, source };
}

function isRetryable(error: unknown): boolean {
  if (error instanceof StreamSilentError) return true;
  if (APICallError.isInstance(error)) return error.isRetryable;
  // Network failures before any response (connection reset, DNS) are worth another try.
  return error instanceof TypeError;
}

function isAuthFailure(error: unknown): boolean {
  return APICallError.isInstance(error) && (error.statusCode === 401 || error.statusCode === 403);
}

/** The SDK's usage, split the way prices are: uncached input, cache reads, cache writes, output. */
function toTokenUsage(u: LanguageModelUsage): TokenUsage {
  const cachedInputTokens = u.inputTokenDetails.cacheReadTokens ?? 0;
  const cacheWriteTokens = u.inputTokenDetails.cacheWriteTokens ?? 0;
  const inputTokens =
    u.inputTokenDetails.noCacheTokens ?? Math.max(0, (u.inputTokens ?? 0) - cachedInputTokens - cacheWriteTokens);
  const reasoningTokens = u.outputTokenDetails?.reasoningTokens;
  return {
    inputTokens,
    cachedInputTokens,
    cacheWriteTokens,
    outputTokens: u.outputTokens ?? 0,
    ...(reasoningTokens ? { reasoningTokens } : {}),
  };
}
