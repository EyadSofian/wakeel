/** A failure the model reads: what went wrong and what to try. Marked so instrumentation sees it. */
export const TOOL_FAILED = "__tool_failed__";
export function failure(error: string, fix: string): string {
  return JSON.stringify({ [TOOL_FAILED]: true, error, fix });
}
export function isFailure(text: string): boolean {
  return text.startsWith(`{"${TOOL_FAILED}":true`);
}
