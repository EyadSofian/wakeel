import type { KnowledgeSourceSummary } from "@wakeel/contracts/browser";
import type { MessageKey } from "../../i18n";

/**
 * What the Knowledge screen shows about ingestion (ADR-082), read only from the source summaries
 * the API returns: no number here is estimated or animated toward.
 */

/** The six stages in order, each with the catalogue key of its name. */
export const STAGES = [
  { stage: "fetch", labelKey: "knowledge.stage.fetch" },
  { stage: "parse", labelKey: "knowledge.stage.parse" },
  { stage: "normalise", labelKey: "knowledge.stage.normalise" },
  { stage: "chunk", labelKey: "knowledge.stage.chunk" },
  { stage: "embed", labelKey: "knowledge.stage.embed" },
  { stage: "index", labelKey: "knowledge.stage.index" },
] as const satisfies readonly { stage: string; labelKey: MessageKey }[];

export type Phase = "queued" | "discovering" | "processing" | "ready" | "partial" | "failed";

/**
 * Where a source is. A source's own status turns `ready` as soon as its pages are found and queued,
 * long before they are indexed, so the documents decide: it is finished only when every document
 * is ready or failed.
 */
export function sourcePhase(s: KnowledgeSourceSummary): Phase {
  if (s.status === "failed") return "failed";
  if (s.status === "syncing") return "discovering";
  if (s.documents === 0) return s.status === "ready" ? "ready" : "queued";
  if (s.ready + s.failed < s.documents) return "processing";
  if (s.failed === 0) return "ready";
  return s.ready === 0 ? "failed" : "partial";
}

export const isSettled = (p: Phase) => p === "ready" || p === "partial" || p === "failed";

export type StageState = "done" | "active" | "waiting";
export interface StageView {
  stage: string;
  labelKey: MessageKey;
  done: number;
  running: number;
  failed: number;
  state: StageState;
}

/**
 * The six stages of a source with their counters. The active stage is the furthest one that has
 * work running; before any stage runs, the first unfinished one. A stage is done when every
 * document that is not failed has passed it.
 */
export function stageViews(s: KnowledgeSourceSummary): StageView[] {
  const alive = Math.max(0, s.documents - s.failed);
  const rows = STAGES.map(({ stage, labelKey }) => {
    const found = s.stages.find((x) => x.stage === stage);
    return { stage, labelKey, done: found?.done ?? 0, running: found?.running ?? 0, failed: found?.failed ?? 0 };
  });
  const finished = (r: (typeof rows)[number]) => s.documents > 0 && r.done >= alive && r.running === 0;
  let active = -1;
  rows.forEach((r, i) => {
    if (r.running > 0) active = i;
  });
  if (active === -1 && !isSettled(sourcePhase(s))) active = rows.findIndex((r) => !finished(r));
  return rows.map((r, i) => ({
    ...r,
    state: i === active ? "active" : finished(r) || (active !== -1 && i < active) ? "done" : "waiting",
  }));
}

export interface Activity {
  /** Sources still being read. */
  working: number;
  documents: number;
  ready: number;
  failed: number;
  settled: boolean;
}

/** One line for the whole bot: what the floating activity shows. */
export function activity(sources: readonly KnowledgeSourceSummary[]): Activity {
  const working = sources.filter((s) => !isSettled(sourcePhase(s)));
  return {
    working: working.length,
    documents: sources.reduce((n, s) => n + s.documents, 0),
    ready: sources.reduce((n, s) => n + s.ready, 0),
    failed: sources.reduce((n, s) => n + s.failed, 0),
    settled: working.length === 0,
  };
}

/** Faster while something is being read, slow when everything is settled. */
export const pollEvery = (a: Activity) => (a.settled ? 15_000 : 2_000);

/**
 * A queue that runs at most `limit` tasks at a time, in order of arrival, however many batches are
 * added while it works. A failing task rejects only its own promise.
 */
export function createLimiter(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    // A finished task hands its slot straight to the next waiting one, so a task added in between
    // cannot take it and run one over the limit.
    if (running >= limit) await new Promise<void>((resume) => waiting.push(resume));
    else running += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}

export const UPLOAD_CONCURRENCY = 3;
/** How long "Knowledge ready" stays before the activity folds away. */
export const READY_NOTICE_MS = 6_000;
