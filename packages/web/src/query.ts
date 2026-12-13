import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./api";

/**
 * Whether a failed query is worth another try (ADR-102 §3). A problem from the api below 500 is an
 * answer, not a blip: retrying a 403 or a 404 only delays the screen that explains it, and in the
 * Back Office a 403 is a normal answer rather than a fault. Network failures and server errors get
 * two more tries.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.problem.status > 0 && error.problem.status < 500) return false;
  return failureCount < 2;
}

/** The query client both web apps start with. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false },
    },
  });
}
