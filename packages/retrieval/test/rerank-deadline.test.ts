import { AppError } from "@wakeel/contracts";
import { afterEach, describe, expect, test, vi } from "vitest";
import { withinDeadline } from "../adapters/service";

describe("withinDeadline", () => {
  afterEach(() => vi.useRealTimers());

  test("passes through an answer that arrives in time", async () => {
    vi.useFakeTimers();
    await expect(withinDeadline(Promise.resolve([{ index: 0, score: 1 }]), 9_000, "bge")).resolves.toEqual([
      { index: 0, score: 1 },
    ]);
  });

  test("a reranker past the deadline is model_unavailable, so the search answers from the fused order", async () => {
    vi.useFakeTimers();
    const never = new Promise<never>(() => undefined);
    const race = withinDeadline(never, 9_000, "bge");
    const caught = race.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(9_000);
    const error = await caught;
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe("model_unavailable");
  });

  test("a late failure of the abandoned call is not an unhandled rejection", async () => {
    vi.useFakeTimers();
    let fail!: (e: Error) => void;
    const work = new Promise<never>((_, reject) => {
      fail = reject;
    });
    const race = withinDeadline(work, 1_000, "bge").catch(() => "fell back");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await race).toBe("fell back");
    fail(new Error("late"));
    await vi.advanceTimersByTimeAsync(0);
  });
});
