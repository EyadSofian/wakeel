import { AppError } from "@wakeel/contracts";
import { afterEach, describe, expect, test, vi } from "vitest";
import { createRerankGate } from "../adapters/service";

/**
 * ADR-072: a reranker that missed its deadline is not waited on again until a background probe
 * answers in time. On 2026-11-30 every live search waited 2.5 s for a reranker that never answered.
 */
describe("createRerankGate", () => {
  afterEach(() => vi.useRealTimers());

  const order = [{ index: 0, score: 1 }];
  const never = () => new Promise<never>(() => undefined);
  const setup = () => {
    let clock = 0;
    const gate = createRerankGate({ cooldownMs: 300_000, deadlineMs: 2_500, now: () => clock });
    return { gate, advance: (ms: number) => (clock += ms) };
  };
  const codeOf = async (p: Promise<unknown>) => {
    const e = await p.catch((error: unknown) => error);
    expect(e).toBeInstanceOf(AppError);
    return (e as AppError).code;
  };

  test("a reranker that answers in time is used and stays in use", async () => {
    vi.useFakeTimers();
    const { gate } = setup();
    await expect(gate.run("bge", async () => order)).resolves.toEqual({ order, skipped: false });
    await expect(gate.run("bge", async () => order)).resolves.toEqual({ order, skipped: false });
  });

  test("after a missed deadline the next searches skip it at once, without waiting", async () => {
    vi.useFakeTimers();
    const { gate } = setup();
    const first = gate.run("bge", never);
    const firstCode = codeOf(first);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(await firstCode).toBe("model_unavailable");

    const work = vi.fn(async () => order);
    await expect(gate.run("bge", work)).resolves.toEqual({ order: undefined, skipped: true });
    expect(work).not.toHaveBeenCalled();
  });

  test("a failure of another model does not skip this one", async () => {
    vi.useFakeTimers();
    const { gate } = setup();
    const slow = codeOf(gate.run("slow", never));
    await vi.advanceTimersByTimeAsync(2_500);
    await slow;
    await expect(gate.run("fast", async () => order)).resolves.toEqual({ order, skipped: false });
  });

  test("after the cooldown a background probe runs while the search still skips; a fast probe brings it back", async () => {
    vi.useFakeTimers();
    const { gate, advance } = setup();
    const missed = codeOf(gate.run("bge", never));
    await vi.advanceTimersByTimeAsync(2_500);
    await missed;

    advance(300_000);
    const probe = vi.fn(async () => order);
    await expect(gate.run("bge", probe)).resolves.toEqual({ order: undefined, skipped: true });
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    await expect(gate.run("bge", async () => order)).resolves.toEqual({ order, skipped: false });
  });

  test("a slow probe keeps it skipped for another cooldown, and only one probe runs at a time", async () => {
    vi.useFakeTimers();
    const { gate, advance } = setup();
    const missed = codeOf(gate.run("bge", never));
    await vi.advanceTimersByTimeAsync(2_500);
    await missed;

    advance(300_000);
    const probe = vi.fn(never);
    await gate.run("bge", probe);
    await gate.run("bge", probe);
    expect(probe).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_500);
    advance(2_500);

    const next = vi.fn(async () => order);
    await expect(gate.run("bge", next)).resolves.toEqual({ order: undefined, skipped: true });
    expect(next).not.toHaveBeenCalled();
  });

  test("an error that is not a timeout or rate limit is thrown and does not skip", async () => {
    vi.useFakeTimers();
    const { gate } = setup();
    const broken = gate.run("bge", async () => {
      throw new AppError("model_auth_failed");
    });
    expect(await codeOf(broken)).toBe("model_auth_failed");
    await expect(gate.run("bge", async () => order)).resolves.toEqual({ order, skipped: false });
  });
});
