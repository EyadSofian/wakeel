import type { ErrorCode } from "@wakeel/contracts/browser";
import { ApiError } from "@wakeel/web/api";
import { describe, expect, test, vi } from "vitest";
import { withStepUp } from "./step-up";

const problem = (code: string) =>
  new ApiError({ type: "urn:x", title: "t", status: 403, code: code as ErrorCode, fix: "f", requestId: "" });

describe("withStepUp (ADR-103 §5)", () => {
  test("a call that succeeds is not touched, and nobody is asked for a code", async () => {
    const ask = vi.fn(async () => true);
    await expect(withStepUp(async () => 7, ask)).resolves.toBe(7);
    expect(ask).not.toHaveBeenCalled();
  });

  test("a refusal for a missing code asks once, then repeats the call once", async () => {
    const ask = vi.fn(async () => true);
    const run = vi.fn().mockRejectedValueOnce(problem("admin_step_up_required")).mockResolvedValueOnce("done");
    await expect(withStepUp(run, ask)).resolves.toBe("done");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test("when the code is not given, the original refusal stands and the call is not repeated", async () => {
    const refusal = problem("admin_step_up_required");
    const run = vi.fn().mockRejectedValue(refusal);
    await expect(withStepUp(run, async () => false)).rejects.toBe(refusal);
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("any other failure passes through without asking", async () => {
    const ask = vi.fn(async () => true);
    const forbidden = problem("admin_forbidden");
    await expect(withStepUp(() => Promise.reject(forbidden), ask)).rejects.toBe(forbidden);
    expect(ask).not.toHaveBeenCalled();
  });

  test("a second refusal after a code is reported, not looped on", async () => {
    const ask = vi.fn(async () => true);
    const run = vi.fn().mockRejectedValue(problem("admin_step_up_required"));
    await expect(withStepUp(run, ask)).rejects.toBeInstanceOf(ApiError);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
