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
