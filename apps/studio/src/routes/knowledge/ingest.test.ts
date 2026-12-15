import type { KnowledgeSourceSummary } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { activity, createLimiter, pollEvery, sourcePhase, stageViews } from "./ingest";

const source = (over: Partial<KnowledgeSourceSummary> = {}): KnowledgeSourceSummary => ({
  id: "kbs_01m9h23swm6b8knqktm9rpe995" as KnowledgeSourceSummary["id"],
  label: "https://shop.example/",
  kind: "crawl",
  status: "ready",
  lastSyncedAt: null,
  revision: "r",
  documents: 0,
  ready: 0,
  failed: 0,
  error: null,
  lastFailure: null,
  stages: [],
  fileId: null,
  ...over,
});

describe("sourcePhase", () => {
  test.each([
    [{ status: "pending" }, "queued"],
    [{ status: "syncing" }, "discovering"],
    [{ status: "failed" }, "failed"],
    // The source is "ready" once its pages are queued: still processing until every page is done.
    [{ status: "ready", documents: 144, ready: 130 }, "processing"],
    [{ status: "ready", documents: 144, ready: 144 }, "ready"],
    // 130 of 144 with 14 failed is finished, not stuck.
    [{ status: "ready", documents: 144, ready: 130, failed: 14 }, "partial"],
    [{ status: "ready", documents: 2, ready: 0, failed: 2 }, "failed"],
  ] as const)("%o is %s", (over, phase) => {
    expect(sourcePhase(source(over))).toBe(phase);
  });
});

describe("stageViews", () => {
  test("the furthest running stage is active, earlier ones done, later ones waiting", () => {
    const views = stageViews(
      source({
        documents: 10,
        ready: 4,
        stages: [
          { stage: "fetch", done: 10, running: 0, failed: 0 },
          { stage: "parse", done: 10, running: 0, failed: 0 },
          { stage: "normalise", done: 10, running: 0, failed: 0 },
          { stage: "chunk", done: 8, running: 2, failed: 0 },
          { stage: "embed", done: 4, running: 3, failed: 0 },
        ],
      }),
    );
    expect(views.map((v) => v.state)).toEqual(["done", "done", "done", "done", "active", "waiting"]);
    expect(views[4]).toMatchObject({ labelKey: "knowledge.stage.embed", done: 4, running: 3 });
  });

  test("failed documents do not hold a stage open, and a settled source has no active stage", () => {
    const stages = ["fetch", "parse", "normalise", "chunk", "embed", "index"].map((stage) => ({
      stage,
      done: stage === "embed" || stage === "index" ? 9 : 10,
      running: 0,
      failed: stage === "embed" ? 1 : 0,
    }));
    const views = stageViews(source({ documents: 10, ready: 9, failed: 1, stages }));
    expect(views.every((v) => v.state === "done")).toBe(true);
  });

  test("before any stage runs, the first stage is the active one", () => {
    expect(stageViews(source({ status: "ready", documents: 3 }))[0]?.state).toBe("active");
  });
});

test("activity sums the bot's sources and polls faster while something is read", () => {
  const a = activity([
    source({ documents: 144, ready: 130, failed: 14 }),
    source({ kind: "file", documents: 1, ready: 0 }),
  ]);
  expect(a).toEqual({ working: 1, documents: 145, ready: 130, failed: 14, settled: false });
  expect(pollEvery(a)).toBeLessThan(pollEvery({ ...a, working: 0, settled: true }));
});

test("the limiter keeps at most its limit running across batches and runs every task when one fails", async () => {
  const run = createLimiter(3);
  let running = 0;
  let peak = 0;
  const done: number[] = [];
  const task = (n: number) => async () => {
    running += 1;
    peak = Math.max(peak, running);
    await Promise.resolve();
    await Promise.resolve();
    running -= 1;
    if (n === 2) throw new Error("upload failed");
    done.push(n);
  };
  const first = [1, 2, 3, 4].map((n) => run(task(n)));
  const second = [5, 6, 7].map((n) => run(task(n)));
  const results = await Promise.allSettled([...first, ...second]);
  expect(peak).toBe(3);
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
  expect(done.sort()).toEqual([1, 3, 4, 5, 6, 7]);
});
