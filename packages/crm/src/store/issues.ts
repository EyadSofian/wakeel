import { AppError, type ErrorCode } from "@wakeel/contracts";

/** Turns a rule refusal (whose code is an error-catalogue code) into the error the API sends. */
export function raise(issue: {
  code: string;
  missing?: string[] | undefined;
  stage?: string | undefined;
  stages?: string[] | undefined;
}): never {
  const params: Record<string, string> = {};
  if (issue.missing) params["missing"] = issue.missing.join(", ");
  if (issue.stage) params["stage"] = issue.stage;
  if (issue.stages) params["stages"] = issue.stages.join(", ");
  throw new AppError(issue.code as ErrorCode, params);
}

/** Optimistic concurrency (architecture §3): the revision the client edited must still be current. */
export function checkRevision(current: number, expected: number, doc: unknown): void {
  if (current !== expected) throw new AppError("revision_conflict", {}, { current: { rev: current, doc } });
}

export const isUniqueViolation = (error: unknown): boolean => {
  let e: unknown = error;
  while (e instanceof Error) {
    if ((e as { code?: string }).code === "23505") return true;
    e = e.cause;
  }
  return false;
};
