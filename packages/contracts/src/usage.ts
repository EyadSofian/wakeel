import { z } from "zod";
import { BotId, ConversationId, Json, TurnId } from "./common";

export const UsageKind = z.enum([
  "conversation",
  "llm_tokens",
  "embedding_tokens",
  "rerank_units",
  "code_ms",
  "kb_storage_bytes",
  "table_rows",
  "webhook_deliveries",
  // ADR-120 §2: one per generated image.
  "images",
  // ADR-133 §3: how long a customer's voice note was.
  "audio_ms",
]);
export const UsageMode = z.enum(["live", "emulator", "eval"]);
export const NewUsage = z
  .object({
    kind: UsageKind,
    quantity: z.number().finite().nonnegative(),
    unit: z.enum(["conversations", "tokens", "units", "ms", "bytes", "rows", "deliveries", "images"]),
    model: z.string().optional(),
    costMicroUsd: z.number().int().nonnegative().default(0),
    mode: UsageMode,
    botId: BotId.optional(),
    conversationId: ConversationId.optional(),
    turnId: TurnId.optional(),
    detail: z.record(z.string(), Json).default({}),
    sourceKey: z.string().min(1).max(500).optional(),
  })
  .refine(
    (event) =>
      event.unit ===
      {
        conversation: "conversations",
        llm_tokens: "tokens",
        embedding_tokens: "tokens",
        rerank_units: "units",
        code_ms: "ms",
        kb_storage_bytes: "bytes",
        table_rows: "rows",
        webhook_deliveries: "deliveries",
        images: "images",
        audio_ms: "ms",
      }[event.kind],
    { message: "Use the unit defined for this usage kind", path: ["unit"] },
  );
export type NewUsage = z.infer<typeof NewUsage>;

/** Architecture §2.3: UTC daily usage, retaining mode so only live entries reach billing. */
export const DailyUsage = z.object({
  day: z.iso.date(),
  botId: BotId.nullable(),
  kind: UsageKind,
  model: z.string().nullable(),
  mode: UsageMode,
  quantity: z.number().finite().nonnegative(),
  costMicroUsd: z.number().int().nonnegative(),
});
export type DailyUsage = z.infer<typeof DailyUsage>;

/** One day's counts in a usage overview. Live and test traffic are never added together. */
export const UsageCounts = z.object({
  conversations: z.number().nonnegative(),
  llmTokens: z.number().nonnegative(),
  embeddingTokens: z.number().nonnegative(),
  codeMs: z.number().nonnegative(),
  webhookDeliveries: z.number().nonnegative(),
});
export type UsageCounts = z.infer<typeof UsageCounts>;

/**
 * `GET /v1/workspaces/{id}/usage?days=7|30|90` (ADR-099 §6): daily counts, oldest first, with live
 * traffic apart from test traffic (the emulator and evals), and each agent's live share.
 */
export const UsageOverview = z.object({
  from: z.iso.date(),
  until: z.iso.date(),
  days: z.array(z.object({ day: z.iso.date(), live: UsageCounts, test: UsageCounts })),
  agents: z.array(
    z.object({ botId: BotId, conversations: z.number().nonnegative(), llmTokens: z.number().nonnegative() }),
  ),
});
export type UsageOverview = z.infer<typeof UsageOverview>;
