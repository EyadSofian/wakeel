import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { AppError } from "@wakeel/contracts";
import type { EmbeddingModel, ImageModel, LanguageModel, TranscriptionModel } from "ai";
import type { ModelEntry } from "./registry";

/**
 * Provider adapters (ADR-010): the AI SDK's provider packages behind one function. The SDK's types
 * stay in this package; callers see `LlmClient` only.
 */

export interface Credential {
  apiKey: string;
  /** For OpenAI-compatible servers (vLLM, Ollama, OpenRouter). */
  baseURL?: string;
  source: "workspace" | "platform";
}

export interface ModelFactory {
  language(model: ModelEntry, credential: Credential): LanguageModel;
  embedding(model: ModelEntry, credential: Credential): EmbeddingModel;
  /** ADR-120 §2: an image model on the platform key. */
  image?(provider: "openai" | "google", modelId: string, credential: Credential): ImageModel;
  /** ADR-133 §3: a speech-to-text model on the platform key. */
  transcription?(modelId: string, credential: Credential): TranscriptionModel;
}

export const aiSdkModels: ModelFactory = {
  language(model, c) {
    if (model.kind !== "chat") throw new AppError("model_not_configured");
    switch (model.provider) {
      case "anthropic":
        return createAnthropic({ apiKey: c.apiKey })(model.providerModel);
      case "openai":
        // Chat Completions, not the default Responses API: only Chat Completions honours stop
        // sequences, which the Autonomous Node's protocol ends every reply with (found live, task 6.5).
        return createOpenAI({ apiKey: c.apiKey }).chat(model.providerModel);
      case "google":
        return createGoogle({ apiKey: c.apiKey })(model.providerModel);
      case "openai-compatible":
        return createOpenAICompatible({ name: "compatible", apiKey: c.apiKey, baseURL: requireBaseUrl(model, c) })(
          model.providerModel,
        );
      case "cohere":
      case "tei":
        throw new AppError("model_not_configured");
    }
  },
  image(provider, modelId, c) {
    return provider === "openai"
      ? createOpenAI({ apiKey: c.apiKey }).image(modelId)
      : createGoogle({ apiKey: c.apiKey }).image(modelId);
  },
  transcription(modelId, c) {
    return createOpenAI({ apiKey: c.apiKey }).transcription(modelId);
  },
  embedding(model, c) {
    switch (model.provider) {
      case "openai":
        return createOpenAI({ apiKey: c.apiKey }).embedding(model.providerModel);
      case "google":
        return createGoogle({ apiKey: c.apiKey }).embedding(model.providerModel);
      case "openai-compatible":
        return createOpenAICompatible({
          name: "compatible",
          apiKey: c.apiKey,
          baseURL: requireBaseUrl(model, c),
        }).embeddingModel(model.providerModel);
      case "anthropic":
        throw new Error(`${model.id}: Anthropic has no embedding models`);
      case "cohere":
      case "tei":
        throw new AppError("model_not_configured");
    }
  },
};

function requireBaseUrl(model: ModelEntry, c: Credential): string {
  if (!c.baseURL) throw new Error(`${model.id}: an OpenAI-compatible model needs a base URL with its key`);
  // The SDK owns its transport here and would bypass the SSRF guard. No compatible model ships
  // with an egress transport yet; fail closed instead of enabling arbitrary provider URLs.
  throw new AppError("fetch_blocked", { host: new URL(c.baseURL).hostname });
}
