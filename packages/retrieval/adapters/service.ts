import {
  AppError,
  type ModelProvider,
  modelBaseUrlSecret,
  modelKeySecret,
  type SearchCitations,
  SearchRequest,
} from "@wakeel/contracts";
import {
  conversationAccessGroups,
  type Database,
  getWorkspace,
  insertUsageEvent,
  type Keyring,
  readSecretValue,
  resolveSearchBases,
  searchCandidates,
  searchNeighbours,
} from "@wakeel/db";
import type { CallContext, LlmClient, RerankHttpRequest, UsageEvent } from "@wakeel/llm";
import { queryTokens } from "../src/arabic";
import { createSearch, type RetrievalTrace } from "../src/search";

export type { RetrievalRecord } from "@wakeel/contracts";

import type { RetrievalRecord } from "@wakeel/contracts";

/** The card, explicit tool and Code API share this bot-scoped retrieval service (ADR-043). */
export function turnKnowledge(
  deps: {
    db: Database;
    llm: Pick<LlmClient, "embed" | "rerank">;
    now?: () => number;
    /** Tests supply their own; live searches share one per process. */
    rerankGate?: ReturnType<typeof createRerankGate>;
  },
  turn: CallContext & { botId: string },
  record: (trace: RetrievalRecord) => void,
) {
  // Guest Promise.all may issue searches concurrently. They run in parallel; only the labels are
  // taken in one synchronous step (CitationLedger), so a later reply cannot replace the source behind
  // a label already returned to the model.
  let citations: SearchCitations | undefined;
  return {
    /** `trigger` labels the search's span: the automatic search, a node's tool, a card, or code (ADR-055). */
    search(raw: unknown, previous?: SearchCitations, options: { trigger?: RetrievalRecord["trigger"] } = {}) {
      const run = (async () => {
        const request = SearchRequest.parse(raw);
        const now = deps.now ?? Date.now,
          start = now();
        let attrs: RetrievalTrace = {
          query: request.query,
          queryNormalised: queryTokens(request.query).join(" "),
          kbIds: request.kbIds,
          dense: [],
          lexical: [],
          fused: [],
          reranked: [],
          returned: 0,
        };
        let rerankSkipped = false;
        let rerankNotSet = false;
        const context = {
          workspaceId: turn.workspaceId,
          botId: turn.botId,
          ...(turn.conversationId ? { conversationId: turn.conversationId } : {}),
          ...(turn.turnId ? { turnId: turn.turnId } : {}),
          mode: turn.mode,
        };
        try {
          const settings = await deps.db.withWorkspace(turn.workspaceId, (tx) => getWorkspace(tx));
          // Reranking sharpens the order; it is not required. A workspace that has not chosen a
          // reranker (every new one) searches with the fused hybrid order instead of failing every
          // search with model_not_configured (found live, 2026-12-11).
          const rerankModel = settings.settings.rerankModel;
          // ADR-087 §4: the conversation's verified groups decide which grouped documents it may
          // see. They come from the Bridge-set end user, never from the request or the model.
          const accessGroups = turn.conversationId
            ? await deps.db.withWorkspace(turn.workspaceId, (tx) =>
                conversationAccessGroups(tx, turn.conversationId as string),
              )
            : [];
          const search = createSearch({
            resolve: (ids) => deps.db.withWorkspace(turn.workspaceId, (tx) => resolveSearchBases(tx, turn.botId, ids)),
            embed: async (model, query) => {
              const result = await deps.llm.embed({
                model: modelId(model),
                values: [query],
                purpose: "kb_query",
                context,
              });
              const vector = result.embeddings[0];
              if (!vector) throw new AppError("model_unavailable", { model });
              return vector;
            },
            candidates: (input) =>
              deps.db.withWorkspace(turn.workspaceId, (tx) =>
                searchCandidates(tx, turn.botId, { ...input, accessGroups }),
              ),
            neighbours: (refs) =>
              deps.db.withWorkspace(turn.workspaceId, (tx) =>
                searchNeighbours(tx, turn.botId, request.kbIds, refs, accessGroups),
              ),
            rerank: async (query, candidates) => {
              if (!rerankModel) {
                rerankNotSet = true;
                throw new AppError("model_unavailable", { model: "rerank" });
              }
              const model = modelId(rerankModel);
              const gated = await (deps.rerankGate ?? liveRerankGate).run(model, () =>
                deps.llm.rerank({
                  model,
                  query,
                  documents: candidates.map((c) => [...c.headingPath, c.text].join("\n")),
                  purpose: "kb_rerank",
                  context,
                }),
              );
              if (gated.skipped || !gated.order) {
                rerankSkipped = true;
                throw new AppError("model_unavailable", { model });
              }
              return gated.order;
            },
            trace: (trace) => {
              attrs = trace;
            },
          });
          const result = await search(request, {
            current: () => citations ?? previous,
            update: (next) => {
              citations = next;
            },
          });
          const { rerankError, ...searched } = attrs;
          record({
            ...searched,
            startedAt: new Date(start).toISOString(),
            durationMs: Math.max(0, now() - start),
            // The search answered from the fused order; the span still shows what failed, and
            // whether the reranker was skipped after an earlier miss rather than waited on.
            ...(rerankError && !rerankNotSet
              ? { error: rerankSkipped ? `rerank_skipped: ${rerankError}` : `rerank_fallback: ${rerankError}` }
              : {}),
            ...(options.trigger ? { trigger: options.trigger } : {}),
          });
          return result;
        } catch (error) {
          const { rerankError: _unused, ...searched } = attrs;
          record({
            ...searched,
            startedAt: new Date(start).toISOString(),
            durationMs: Math.max(0, now() - start),
            error: error instanceof AppError ? error.code : "internal_error",
            ...(options.trigger ? { trigger: options.trigger } : {}),
          });
          throw error;
        }
      })();
      return run;
    },
  };
}

/**
 * How long a live search waits for the reranker before answering from the fused order (search.ts).
 * On 2026-11-30 the CPU reranker took 5–10 s per search and sometimes past the client's 15 s and its
 * retries, about 32 s, and then the search failed. The reply should not wait on ordering.
 * Later that day it took 17–25 s for 30 passages (7–11 s cut to 800 characters), so it missed a 9 s
 * deadline on every live search: each one waited 9 s and then used the fused order anyway, and the
 * customer acceptance suite (24/24) was measured on that fused order. 2.5 s keeps the reranker when
 * it is fast and stops paying for it when it is not.
 */
export const RERANK_DEADLINE_MS = 2_500;

/** How long a reranker that missed its deadline is skipped before a background probe tries it. */
export const RERANK_COOLDOWN_MS = 5 * 60_000;

/** Failures that mean "too slow or too busy", which the search answers from the fused order. */
const SLOW_CODES = new Set(["model_unavailable", "rate_limited"]);

/**
 * Stops waiting on a reranker that cannot answer in time (ADR-072). On 2026-11-30 every live search
 * from 11:00 waited the full 2.5 s deadline and then used the fused order anyway, so the wait bought
 * nothing and the abandoned requests kept the CPU reranker busy. After a missed deadline the model is
 * skipped at once for `cooldownMs`; then one background probe, which no search waits for, decides
 * whether searches use it again. Every skip is visible on the search's span. State is per process
 * and per model.
 */
export function createRerankGate(options: { cooldownMs: number; deadlineMs: number; now: () => number }) {
  const skipUntil = new Map<string, number>();
  const probing = new Set<string>();
  const isSlow = (error: unknown) => error instanceof AppError && SLOW_CODES.has(error.code);
  return {
    async run<T>(model: string, work: () => Promise<T>): Promise<{ order: T | undefined; skipped: boolean }> {
      const until = skipUntil.get(model);
      if (until !== undefined) {
        if (options.now() >= until && !probing.has(model)) {
          probing.add(model);
          withinDeadline(work(), options.deadlineMs, model)
            .then(
              () => skipUntil.delete(model),
              () => skipUntil.set(model, options.now() + options.cooldownMs),
            )
            .finally(() => probing.delete(model));
        }
        return { order: undefined, skipped: true };
      }
      try {
        return { order: await withinDeadline(work(), options.deadlineMs, model), skipped: false };
      } catch (error) {
        if (isSlow(error)) skipUntil.set(model, options.now() + options.cooldownMs);
        throw error;
      }
    },
  };
}

/** The live searches' gate; one per process, as the reranker it guards is shared. */
const liveRerankGate = createRerankGate({
  cooldownMs: RERANK_COOLDOWN_MS,
  deadlineMs: RERANK_DEADLINE_MS,
  now: () => Date.now(),
});

/** Rejects with model_unavailable after `ms`; the late answer is ignored. */
export function withinDeadline<T>(work: Promise<T>, ms: number, model: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AppError("model_unavailable", { model })), ms);
  });
  work.catch(() => undefined);
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

function modelId(ref: string) {
  const at = ref.indexOf(":");
  return at < 0 ? ref : ref.slice(at + 1);
}

/** Provider-defined addresses pass through the same SSRF guard as every other tenant URL. */
export function rerankThroughEgress(options: { egressUrl: string; egressToken: string }) {
  return async (input: RerankHttpRequest): Promise<{ status: number; body: unknown }> => {
    const response = await fetch(new URL("/v1/fetch", options.egressUrl), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
      body: JSON.stringify({
        workspaceId: input.context.workspaceId,
        url: input.url,
        method: "POST",
        headers: input.headers,
        body: JSON.stringify(input.body),
        bodyEncoding: "utf8",
        redirect: "manual",
        timeoutMs: 10_000,
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status !== 200) {
      // Only egress's refusal is a refusal; a reranker that did not answer is retried by the client.
      const problem: unknown = await response.json().catch(() => undefined);
      const code = problem && typeof problem === "object" && "code" in problem ? problem.code : undefined;
      throw new AppError(code === "fetch_blocked" ? "fetch_blocked" : "model_unavailable");
    }
    const raw: unknown = await response.json();
    if (
      !raw ||
      typeof raw !== "object" ||
      !("status" in raw) ||
      !("body" in raw) ||
      typeof raw.status !== "number" ||
      typeof raw.body !== "string"
    )
      throw new AppError("model_unavailable");
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(raw.body, "base64").toString("utf8"));
    } catch {
      throw new AppError("model_unavailable");
    }
    return { status: raw.status, body };
  };
}

/** BYOK (architecture §7): a workspace's provider key from `workspace_secrets`. */
export function workspaceCredentials(db: Database, keyring: Keyring) {
  return {
    async workspaceKey(workspaceId: string, provider: ModelProvider) {
      return db.withWorkspace(workspaceId, async (tx) => {
        const key = await readSecretValue(tx, keyring, workspaceId, modelKeySecret(provider));
        if (!key) return undefined;
        const baseUrl =
          provider === "openai-compatible" || provider === "tei"
            ? await readSecretValue(tx, keyring, workspaceId, modelBaseUrlSecret(provider))
            : undefined;
        return { apiKey: key.reveal(), ...(baseUrl ? { baseURL: baseUrl.reveal() } : {}) };
      });
    },
    // No plan offers platform keys yet (Phase 13): every workspace brings its own.
    platformKey: async () => undefined,
    platformKeysAllowed: async () => false,
  };
}

const USAGE_UNITS = {
  rerank_units: "units",
  images: "images",
  audio_ms: "ms",
  llm_tokens: "tokens",
  embedding_tokens: "tokens",
} as const;

/** Writes one `usage_events` row per model call (task 6.1). */
export function recordUsage(db: Database) {
  return async (e: UsageEvent) => {
    await db.withWorkspace(e.workspaceId, (tx) =>
      insertUsageEvent(tx, {
        kind: e.kind,
        quantity:
          e.kind === "rerank_units"
            ? (e.rerankUnits ?? 0)
            : e.kind === "images"
              ? (e.images ?? 0)
              : e.kind === "audio_ms"
                ? (e.audioMs ?? 0)
                : e.usage.inputTokens + e.usage.cachedInputTokens + e.usage.cacheWriteTokens + e.usage.outputTokens,
        unit: USAGE_UNITS[e.kind],
        model: e.model,
        costMicroUsd: e.costMicroUsd,
        mode: e.mode,
        ...(e.botId ? { botId: e.botId } : {}),
        ...(e.conversationId ? { conversationId: e.conversationId } : {}),
        ...(e.turnId ? { turnId: e.turnId } : {}),
        detail: { ...e.usage, provider: e.provider, keySource: e.keySource, purpose: e.purpose },
      }),
    );
  };
}
