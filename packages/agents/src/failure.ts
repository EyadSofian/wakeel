/** A failure the model reads: what went wrong and what to try. Marked so instrumentation sees it. */
export const TOOL_FAILED = "__tool_failed__";
/** `code` is the error's code from `errors.ts` when there is one, so the trace can show it. */
export function failure(error: string, fix: string, code?: string): string {
  return JSON.stringify({ [TOOL_FAILED]: true, ...(code ? { code } : {}), error, fix });
}
export function isFailure(text: string): boolean {
  return text.startsWith(`{"${TOOL_FAILED}":true`);
}
