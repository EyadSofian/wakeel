import { DelayedError, type Job } from "bullmq";
import { describe, expect, test } from "vitest";
import { ingestProcessor } from "../src/kb";
import { INGEST_SLOTS, INGEST_WORK_SLOTS, memorySlotStore, workspaceSlots } from "../src/kb/slots";

/**
 * ADR-087 §7 (8.19): one workspace's 50,000-document import must not starve another's ten-file
 * upload. Each workspace runs at most INGEST_SLOTS ingest stages at once; the rest wait their turn.
 */

describe("workspaceSlots", () => {
  test("a workspace gets at most its limit, and another workspace is not affected", async () => {
    const slots = workspaceSlots(
      memorySlotStore(() => 0),
      { limit: 2, ttlMs: 60_000 },
    );
    const a1 = await slots.acquire("ws_a", "j1");
    const a2 = await slots.acquire("ws_a", "j2");
    expect(a1 && a2).toBeTruthy();
    expect(await slots.acquire("ws_a", "j3")).toBeUndefined();
    expect(await slots.acquire("ws_b", "j4")).toBeTruthy();
    if (a1) await slots.release(a1);
    expect(await slots.acquire("ws_a", "j3")).toBeTruthy();
  });

  test("a slot held by a crashed worker frees itself after its lease", async () => {
    let now = 0;
    const slots = workspaceSlots(
      memorySlotStore(() => now),
      { limit: 1, ttlMs: 1_000 },
    );
    expect(await slots.acquire("ws_a", "j1")).toBeTruthy();
    expect(await slots.acquire("ws_a", "j2")).toBeUndefined();
    now = 1_001;
    expect(await slots.acquire("ws_a", "j2")).toBeTruthy();
  });

  test("releasing a slot another job took over after the lease leaves it alone", async () => {
    let now = 0;
    const store = memorySlotStore(() => now);
    const slots = workspaceSlots(store, { limit: 1, ttlMs: 1_000 });
    const stale = await slots.acquire("ws_a", "j1");
    now = 2_000;
    const fresh = await slots.acquire("ws_a", "j2");
    if (stale) await slots.release(stale);
    expect(await slots.acquire("ws_a", "j3")).toBeUndefined();
    if (fresh) await slots.release(fresh);
    expect(await slots.acquire("ws_a", "j3")).toBeTruthy();
  });

  test("the default limit is four", () => {
    expect(INGEST_SLOTS).toBe(4);
  });
});

describe("ingestProcessor with slots", () => {
  const fakeJob = (id: string, workspaceId = "ws_a") => {
    const delayed: number[] = [];
    const job = {
      id,
      data: { workspaceId, documentId: `doc_${id}`, stage: "embed" },
      moveToDelayed: async (at: number) => {
        delayed.push(at);
      },
    } as unknown as Job;
    return { job, delayed };
  };

  test("a stage without a free slot goes back to the queue instead of running or failing", async () => {
    const slots = workspaceSlots(
      memorySlotStore(() => 0),
      { limit: 1, ttlMs: 60_000 },
    );
    let release: () => void = () => {};
    const running = new Promise<void>((r) => {
      release = r;
    });
    const ran: string[] = [];
    const processor = ingestProcessor({} as never, {
      slots,
      now: () => 10_000,
      random: () => 0.5,
      run: async (_deps, data) => {
        ran.push(data.documentId);
        await running;
        return "done";
      },
    });
    const first = fakeJob("1");
    const busy = processor(first.job, {} as never, "t1");
    const second = fakeJob("2");
    await expect(processor(second.job, {} as never, "t2")).rejects.toBeInstanceOf(DelayedError);
    expect(second.delayed).toEqual([10_000 + 3_000 + 1_000]);
    expect(ran).toEqual(["doc_1"]);
    // Another workspace runs at once.
    const other = fakeJob("3", "ws_b");
    const otherRun = processor(other.job, {} as never, "t3");
    release();
    await Promise.all([busy, otherRun]);
    expect(ran).toEqual(["doc_1", "doc_3"]);
    // The slot is free again once the first stage ends, even when a stage throws.
    const third = fakeJob("4");
    await expect(processor(third.job, {} as never, "t4")).resolves.toBe("done");
  });

  test("only the embed stage waits for the model's four slots; other stages use the work pool (ADR-087 §7)", async () => {
    const model = workspaceSlots(
      memorySlotStore(() => 0),
      { limit: 1, ttlMs: 60_000 },
    );
    const work = workspaceSlots(
      memorySlotStore(() => 0),
      { limit: 2, ttlMs: 60_000, pool: "work" },
    );
    let release: () => void = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const ran: string[] = [];
    const processor = ingestProcessor({} as never, {
      slots: model,
      workSlots: work,
      now: () => 0,
      random: () => 0,
      run: async (_deps, data) => {
        ran.push(`${data.stage}:${data.documentId}`);
        await held;
        return "done";
      },
    });
    const job = (id: string, stage: string) =>
      ({
        id,
        data: { workspaceId: "ws_a", documentId: `doc_${id}`, stage },
        moveToDelayed: async () => {},
      }) as unknown as Job;
    // The model slot is busy with one embed...
    const embedding = processor(job("1", "embed"), {} as never, "t1");
    await expect(processor(job("2", "embed"), {} as never, "t2")).rejects.toBeInstanceOf(DelayedError);
    // ...and fetch and parse still run, up to the work pool's own limit.
    const fetching = processor(job("3", "fetch"), {} as never, "t3");
    const parsing = processor(job("4", "parse"), {} as never, "t4");
    await expect(processor(job("5", "chunk"), {} as never, "t5")).rejects.toBeInstanceOf(DelayedError);
    expect(ran).toEqual(["embed:doc_1", "fetch:doc_3", "parse:doc_4"]);
    release();
    await Promise.all([embedding, fetching, parsing]);
  });

  test("the work pool's leases do not collide with the model pool's", async () => {
    const store = memorySlotStore(() => 0);
    const model = workspaceSlots(store, { limit: 1, ttlMs: 60_000 });
    const work = workspaceSlots(store, { limit: 1, ttlMs: 60_000, pool: "work" });
    expect(await model.acquire("ws_a", "a")).toBeTruthy();
    expect(await work.acquire("ws_a", "b")).toBeTruthy();
    expect(INGEST_WORK_SLOTS).toBeGreaterThan(INGEST_SLOTS);
  });

  test("a stage that throws still gives its slot back", async () => {
    const slots = workspaceSlots(
      memorySlotStore(() => 0),
      { limit: 1, ttlMs: 60_000 },
    );
    const processor = ingestProcessor({} as never, {
      slots,
      run: async () => {
        throw new Error("embed failed");
      },
    });
    await expect(processor(fakeJob("1").job, {} as never, "t1")).rejects.toThrow("embed failed");
    expect(await slots.acquire("ws_a", "x")).toBeTruthy();
  });
});
