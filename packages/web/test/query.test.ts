import { describe, expect, test } from "vitest";
import { ApiError, networkProblem, problemFrom } from "../src/api";
import { createQueryClient, shouldRetry } from "../src/query";

describe("shouldRetry", () => {
  test.each([400, 401, 403, 404, 409, 422])("a %i from the api is an answer, not retried", (status) => {
    expect(shouldRetry(0, new ApiError(problemFrom(status, {})))).toBe(false);
  });

  test("server errors and network failures are retried twice", () => {
    for (const error of [new ApiError(problemFrom(503, {})), new ApiError(networkProblem()), new Error("boom")]) {
      expect(shouldRetry(0, error)).toBe(true);
      expect(shouldRetry(1, error)).toBe(true);
      expect(shouldRetry(2, error)).toBe(false);
    }
  });

  test("the client uses it and does not refetch on focus", () => {
    const options = createQueryClient().getDefaultOptions().queries;
    expect(options?.retry).toBe(shouldRetry);
    expect(options?.refetchOnWindowFocus).toBe(false);
  });
});
