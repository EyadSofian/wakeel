import { RUN_PREVIEW_CHARS } from "@wakeel/contracts";

/**
 * Size rules for what goes back to the model and to the screen.
 *
 * A tool result is pasted into every later model call of the turn, so a big one makes each hop
 * slower and the model less sure what matters. The limits match Mosaed's, which Eyad set as the
 * bar for agents built here: 24,000 characters now, 1,500 for earlier turns, 40 messages of history.
 * Results are cut with a hint the model can act on; previews for people are shorter still.
 */

/** Most characters of one tool result the model reads in the turn it was produced. */
export const MAX_RESULT_CHARS = 24_000;
/** Tool results from earlier turns are kept this short: they were already answered. */
export const OLD_RESULT_CHARS = 1_500;
/** The newest messages the model sees; the window always starts at a person's message. */
export const HISTORY_MESSAGES = 40;

/** Text for anything JSON-like; strings pass through. */
export function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined) return "";
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** A tool result the model reads: compact, and cut with a hint when too long. */
export function forModel(value: unknown, limit = MAX_RESULT_CHARS): string {
  const text = asText(value);
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n…[cut at ${limit} characters: ask for a narrower result with filters or a smaller limit]`;
}

/** A short preview for the Studio and the trace. */
export function preview(value: unknown): string {
  const text = asText(value);
  return text.length <= RUN_PREVIEW_CHARS ? text : `${text.slice(0, RUN_PREVIEW_CHARS)}…`;
}

/**
 * What went wrong, in words a builder can act on: the provider's own message and status, never a
 * stack, with anything that looks like a key or token masked (CLAUDE.md §9: no secrets in traces).
 */
export function errorDetail(err: unknown): string | undefined {
  if (err === undefined || err === null) return undefined;
  const e = err as {
    message?: unknown;
    status?: unknown;
    code?: unknown;
    lc_error_code?: unknown;
    error?: { message?: unknown; type?: unknown; code?: unknown };
    cause?: unknown;
  };
  const parts: string[] = [];
  if (typeof e.status === "number") parts.push(String(e.status));
  const code = e.error?.code ?? e.code ?? e.lc_error_code;
  if (typeof code === "string" && code) parts.push(code);
  const message =
    typeof e.error?.message === "string" ? e.error.message : typeof e.message === "string" ? e.message : String(err);
  parts.push(message);
  const causeDetail =
    e.cause && e.cause !== err && typeof (e.cause as { message?: unknown }).message === "string"
      ? (e.cause as { message: string }).message
      : "";
  if (causeDetail && !message.includes(causeDetail)) parts.push(`(${causeDetail})`);
  return maskSecrets(parts.join(" · ")).slice(0, 500);
}

/** Masks API keys, bearer tokens and long secret-looking strings. */
export function maskSecrets(text: string): string {
  return text
    .replace(/\b(sk|pk|rk|wk)[-_][A-Za-z0-9_-]{8,}/g, "$1-•••")
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 •••")
    .replace(/\b(api[_-]?key|token|secret|password)(["':=\s]+)[^\s"',}]{6,}/gi, "$1$2•••")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "•••");
}
