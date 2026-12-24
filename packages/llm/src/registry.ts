import { AppError, ModelProvider, ModelTier } from "@wakeel/contracts";
import { z } from "zod";
import shipped from "./models.json" with { type: "json" };

/**
 * The model registry (ADR-010): every model's provider, limits, capabilities, prices and Autonomous
 * Node support. Nothing else in the codebase names a model.
 */

const PerMTok = z.number().nonnegative();

export const ModelEntry = z.object({
  id: z.string().min(1).max(100),
  provider: ModelProvider,
  /** The provider's own model id. */
  providerModel: z.string().min(1),
  kind: z.enum(["chat", "embedding", "rerank"]),
  /** Which plans include it (ADR-088 §3.3). Knowledge models stay standard so every plan can search. */
  tier: ModelTier.default("standard"),
  contextWindow: z.number().int().positive(),
  maxOutput: z.number().int().positive(),
  capabilities: z.object({
    vision: z.boolean(),
    caching: z.boolean(),
    structuredOutput: z.boolean(),
    /** False when the provider rejects a `temperature` (OpenAI's GPT-6 family accepts only its default). */
    temperature: z.boolean().default(true),
    /** True when the provider can keep a prompt prefix cached for 12 hours on request (ADR-131). */
    cache12h: z.boolean().default(false),
    /** False when the provider rejects stop sequences; the Autonomous Node then reads `:::end` from the text. */
    stopSequences: z.boolean().default(true),
    /**
     * The reasoning efforts the provider accepts, in its own words and from least to most (ADR-058).
     * Empty for a model without reasoning; a requested effort is then not sent.
     */
    reasoningEfforts: z.array(z.string().min(1)).default([]),
  }),
  /** USD per million tokens; null for self-hosted or unpriced models (cost 0, still metered). */
  prices: z
    .object({
      inputPerMTok: PerMTok,
      outputPerMTok: PerMTok,
      cacheReadPerMTok: PerMTok.optional(),
      cacheWritePerMTok: PerMTok.optional(),
      cacheWrite12hPerMTok: PerMTok.optional(),
      longContext: z
        .object({
          thresholdTokens: z.number().int().positive(),
          inputPerMTok: PerMTok,
          outputPerMTok: PerMTok,
          cacheReadPerMTok: PerMTok.optional(),
          cacheWritePerMTok: PerMTok.optional(),
          cacheWrite12hPerMTok: PerMTok.optional(),
        })
        .optional(),
    })
    .nullable(),
  priceCheckedAt: z.iso.date().optional(),
  /** Set from the adherence evals (task 6.10); "untested" until a report exists. */
  autonomy: z.enum(["supported", "experimental", "unsupported", "untested"]),
  /** Models tried, in order, when this one is unavailable after its retries. */
  fallback: z.array(z.string()).default([]),
});
export type ModelEntry = z.infer<typeof ModelEntry>;

export interface Registry {
  models(): readonly ModelEntry[];
  /** The model, or `model_not_configured` naming it. */
  get(id: string): ModelEntry;
}

/** Validates a registry file: unique ids, and every fallback names a chat model in it. */
export function loadRegistry(raw: unknown): Registry {
  const models = z.object({ models: z.array(ModelEntry) }).parse(raw).models;
  const byId = new Map(models.map((m) => [m.id, m]));
  if (byId.size !== models.length) throw new Error("The model registry has a duplicate id");
  for (const m of models) {
    for (const f of m.fallback) {
      const target = byId.get(f);
      if (!target) throw new Error(`${m.id} falls back to ${f}, which is not in the registry`);
      if (target.kind !== m.kind) throw new Error(`${m.id} falls back to ${f}, which is not a ${m.kind} model`);
    }
  }
  return {
    models: () => models,
    get(id) {
      const m = byId.get(id);
      if (!m) throw new AppError("model_not_configured", {}, { detail: `Model ${id} is not in the registry.` });
      return m;
    },
  };
}

/** The registry shipped with the platform (src/models.json). */
export const registry: Registry = loadRegistry(shipped);

export interface TokenUsage {
  /** Input tokens read at the full price (not from the cache). */
  inputTokens: number;
  cachedInputTokens: number;
  /** Every token written to the cache, whatever its lifetime. */
  cacheWriteTokens: number;
  /** Of `cacheWriteTokens`, those written for 12 hours (ADR-131): they cost more to write. */
  cacheWrite12hTokens?: number;
  outputTokens: number;
  /** Of `outputTokens`, the hidden reasoning (ADR-058): billed as output, and it delays the first token. */
  reasoningTokens?: number;
}

/**
 * The cost of one call in micro-USD (integer). Cache reads without their own price are charged at
 * the input price, which overstates; cache writes without theirs at the input price too. Past
 * `longContext.thresholdTokens` of total input, the long-context prices apply to the whole call.
 */
export function costMicroUsd(model: ModelEntry, usage: TokenUsage): number {
  const p = model.prices;
  if (!p) return 0;
  const totalInput = usage.inputTokens + usage.cachedInputTokens + usage.cacheWriteTokens;
  const long = p.longContext && totalInput > p.longContext.thresholdTokens ? p.longContext : undefined;
  const input = long?.inputPerMTok ?? p.inputPerMTok;
  const output = long?.outputPerMTok ?? p.outputPerMTok;
  // A model without long-context cache prices keeps its ordinary ones.
  const cacheRead = long?.cacheReadPerMTok ?? p.cacheReadPerMTok ?? input;
  const cacheWrite = long?.cacheWritePerMTok ?? p.cacheWritePerMTok ?? input;
  const cacheWrite12h = long?.cacheWrite12hPerMTok ?? p.cacheWrite12hPerMTok ?? cacheWrite;
  const written12h = usage.cacheWrite12hTokens ?? 0;
  // $/MTok × tokens = micro-USD exactly (10^6 cancels).
  return Math.round(
    usage.inputTokens * input +
      usage.cachedInputTokens * cacheRead +
      (usage.cacheWriteTokens - written12h) * cacheWrite +
      written12h * cacheWrite12h +
      usage.outputTokens * output,
  );
}
