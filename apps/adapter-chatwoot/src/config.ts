import { z } from "zod";

/**
 * One (Chatwoot account + agent bot) ↔ (bridge connection) pair (chatwoot-adapter-spec §1). Pairs come
 * from the `ADAPTER_PAIRS` environment variable as JSON, because every field but the slug is a
 * credential or routing detail that belongs to the deployment, not to the repository.
 */
const PairId = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Use 16–64 URL-safe characters");
const Origin = z.url().transform((u) => u.replace(/\/+$/, ""));
const bridgeFields = {
  /** Origin of the platform's public API, without `/v1`. */
  bridgeBaseUrl: Origin,
  bridgeKey: z.string().regex(/^wk_bridge_/, "A bridge key starts with wk_bridge_"),
  /** Active signing secrets, newest first; two during a rotation. */
  bridgeSigningSecrets: z.array(z.string().min(1)).min(1).max(2),
};

export const AgentBotPair = z.object({
  kind: z.literal("agent_bot"),
  /** Random slug; appears in both webhook URLs, so it also authenticates Chatwoot's webhook. */
  id: PairId,
  chatwootBaseUrl: Origin,
  chatwootAccountId: z.number().int().positive(),
  /** Sent as `api_access_token`: the agent bot's token, or an agent token with access to the inbox. */
  chatwootToken: z.string().min(1),
  ...bridgeFields,
  handoffTeamId: z.number().int().positive().optional(),
  handoffAssigneeId: z.number().int().positive().optional(),
  /** Send `conversation_started` when Chatwoot opens a conversation, so the bot can greet first. */
  greetFirst: z.boolean().default(false),
  /** Resolve the Chatwoot conversation when the bot ends it as completed. */
  autoResolve: z.boolean().default(false),
  /** Channels that render `input_select`; others get a numbered list (spec §4). */
  selectChannels: z.array(z.string()).default(["Channel::WebWidget", "Channel::Api"]),
});
/** Today's pairs keep the name every agent-bot module uses. */
export type Pair = z.infer<typeof AgentBotPair>;

/**
 * ADR-110 §1: a pair behind a router (Engosoft's chatwoot-actions) that already gates Chatwoot and
 * speaks the Botpress-webhook protocol. The adapter receives what the router forwards and answers
 * on the router's `/botpress/response` and `/botpress-cloud`, so the router's gates, routing and
 * resolve checks stay where they are.
 */
export const RouterPair = z
  .object({
    kind: z.literal("router"),
    /** Random slug; the inbound URL is `/router/<id>/messages`, so it also authenticates the router. */
    id: PairId,
    /** The router's origin; replies go to `/botpress/response`, hand-overs to `/botpress-cloud`. */
    routerBaseUrl: Origin,
    /** Sent as `x-botpress-secret` on every call to the router. */
    routerSecret: z.string().min(1),
    ...bridgeFields,
    /** Only the inactivity note (ADR-110 §2) reads Chatwoot; replies and hand-overs go to the router. */
    chatwootBaseUrl: Origin.optional(),
    chatwootAccountId: z.number().int().positive().optional(),
    chatwootToken: z.string().min(1).optional(),
    /**
     * ADR-110 §2: after a bot reply, a customer silent for `minutes` gets the conversation opened for
     * a person with `note`, while it still has `label` and is not resolved. Without it, no timer.
     */
    inactivity: z
      .object({
        minutes: z.number().int().min(1).max(60),
        note: z.string().trim().min(1).max(2_000),
        label: z.string().min(1).max(100).default("needs-bot"),
      })
      .optional(),
  })
  .superRefine((pair, ctx) => {
    if (!pair.inactivity) return;
    for (const field of ["chatwootBaseUrl", "chatwootAccountId", "chatwootToken"] as const)
      if (pair[field] === undefined)
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "The inactivity note reads Chatwoot, so it needs this",
        });
  });
export type RouterPair = z.infer<typeof RouterPair>;

/** A pair without `kind` is an agent-bot pair, so every `ADAPTER_PAIRS` from before ADR-110 parses. */
export const AnyPair = z.preprocess(
  (value) =>
    value !== null && typeof value === "object" && !("kind" in value) ? { ...value, kind: "agent_bot" } : value,
  z.discriminatedUnion("kind", [AgentBotPair, RouterPair]),
);
export type AnyPair = z.infer<typeof AnyPair>;

export const AdapterConfig = z.object({
  port: z.coerce.number().int().min(1).max(65_535).default(4600),
  host: z.string().default("::"),
  redisUrl: z.string().optional(),
  pairs: z.array(AnyPair).min(1),
});
export type AdapterConfig = z.infer<typeof AdapterConfig>;

/** Reads the adapter's configuration; throws with the offending path, never with a value. */
export function loadConfig(env: NodeJS.ProcessEnv): AdapterConfig {
  let pairs: unknown;
  try {
    pairs = JSON.parse(env["ADAPTER_PAIRS"] ?? "");
  } catch {
    throw new Error("ADAPTER_PAIRS must be a JSON array of pairs (see apps/adapter-chatwoot/README.md)");
  }
  const parsed = AdapterConfig.safeParse({
    port: env["PORT"],
    host: env["ADAPTER_HOST"],
    redisUrl: env["REDIS_URL"] || undefined,
    pairs,
  });
  if (!parsed.success) {
    const where = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid adapter configuration: ${where}`);
  }
  return parsed.data;
}
