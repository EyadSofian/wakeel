import { DelayedError, type Job, type Queue } from "bullmq";
import { modelId } from "../turn/handoff-summary";
import type { Processor } from "../workers";
import { type IngestDeps, type IngestJob, runStage } from "./ingest";
import type { WorkspaceSlots } from "./slots";
import { type SyncDeps, syncSource } from "./sources";

export { egressGet, mimeOf } from "./egress";
export { cleanMarkdown, type IngestDeps, type IngestJob, ingestDocument, runStage } from "./ingest";
export { rerankThroughEgress, turnKnowledge } from "./search";
export { INGEST_SLOT_TTL_MS, INGEST_SLOTS, memorySlotStore, redisSlotStore, workspaceSlots } from "./slots";
export { enqueueDueSyncs, type SyncDeps, type SyncResult, syncSource } from "./sources";

/** `kb-ingest` (architecture §11): one stage per job, 5 attempts with exponential backoff. */
export function ingestEnqueuer(queue: Queue): (job: IngestJob) => Promise<void> {
  return async (job) => {
    const jobId = `${job.documentId}-${job.stage}`;
    // Failed jobs are kept for inspection (removeOnFail), and BullMQ silently drops an add whose id
    // exists in any state. Without this a stage that once failed could never run again.
    const previous = await queue.getJob(jobId);
    if (previous && (await previous.isFailed())) await previous.remove();
    await queue.add("stage", job, {
      // One live job per document stage: a duplicate request while it waits is dropped.
      jobId,
      attempts: 5,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: true,
      removeOnFail: 1_000,
    });
  };
}

/**
 * The embed stage's model call. Knowledge bases store a `provider:id` reference; the registry names
 * models by id, as the query side already does (packages/retrieval/adapters/service.ts).
 */
export function ingestEmbedder(llm: {
  embed(request: {
    model: string;
    values: string[];
    purpose: string;
    context: { workspaceId: string; mode: "live"; botId: string };
  }): Promise<{ embeddings: number[][] }>;
}): IngestDeps["embed"] {
  return ({ workspaceId, botId, model }) =>
    async (values) =>
      (
        await llm.embed({
          model: modelId(model),
          values,
          purpose: "kb_embed",
          context: { workspaceId, mode: "live", botId },
        })
      ).embeddings;
}

/** How long a stage that found no free slot waits before it tries again, plus up to `jitter`. */
const SLOT_RETRY_MS = 3_000;
const SLOT_RETRY_JITTER_MS = 2_000;

/**
 * Runs one ingestion stage. With `slots`, a workspace runs at most its limit of stages at once
 * (ADR-087 §7); a stage that finds none free goes back to the delayed set without using an attempt.
 */
export function ingestProcessor(
  deps: IngestDeps,
  options: {
    slots?: WorkspaceSlots;
    now?: () => number;
    random?: () => number;
    run?: (deps: IngestDeps, job: IngestJob) => Promise<unknown>;
  } = {},
): Processor {
  const run = options.run ?? runStage;
  return async (job: Job, _log, token) => {
    const data = job.data as IngestJob;
    if (!options.slots) return run(deps, data);
    const slot = await options.slots.acquire(data.workspaceId, `${job.id ?? data.documentId}:${token ?? ""}`);
    if (!slot) {
      const now = (options.now ?? Date.now)();
      const jitter = Math.floor((options.random ?? Math.random)() * SLOT_RETRY_JITTER_MS);
      await job.moveToDelayed(now + SLOT_RETRY_MS + jitter, token);
      throw new DelayedError();
    }
    try {
      return await run(deps, data);
    } finally {
      await options.slots.release(slot);
    }
  };
}

export interface SyncJob {
  workspaceId: string;
  sourceId: string;
}

/** `kb-sync` (architecture §11): one job per source, 3 attempts. */
export function syncEnqueuer(queue: Queue): (job: SyncJob) => Promise<void> {
  return async (job) => {
    await queue.add("sync", job, {
      jobId: job.sourceId,
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: true,
      removeOnFail: true,
    });
  };
}

export function syncProcessor(deps: SyncDeps): Processor {
  return async (job: Job) => {
    const { workspaceId, sourceId } = job.data as SyncJob;
    return syncSource(deps, workspaceId, sourceId);
  };
}
