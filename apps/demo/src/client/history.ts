import { BotMessagePayload, Citation, UserMessagePayload } from "@wakeel/contracts";
import { emptyTranscript, type Transcript, type TranscriptEntry } from "@wakeel/ui";
import { z } from "zod";

/**
 * What the visitor saw, kept in the browser beside the conversation's ids. A reload continues the
 * same conversation on the server, so it shows the same messages too. Only finished messages are
 * kept; errors, notices and text still being written are not.
 */
const KEY = "wakeel-demo-history";
/** Enough for a long demo; the newest are kept. */
export const MAX_SAVED_ITEMS = 120;

type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const SavedMessage = z.object({
  kind: z.literal("message"),
  direction: z.enum(["in", "out"]),
  payload: z.union([BotMessagePayload, UserMessagePayload]),
  citations: z.array(Citation).default([]),
});
const Saved = z.object({ conversationId: z.string(), items: z.array(z.unknown()) });

/** Saves the finished messages of `conversationId`. Blocked or full storage is ignored. */
export function saveHistory(store: KeyValueStore | undefined, conversationId: string, t: Transcript): void {
  const items = t.items
    .filter((i): i is Extract<TranscriptEntry, { kind: "message" }> => i.kind === "message")
    .slice(-MAX_SAVED_ITEMS)
    .map(({ direction, payload, citations }) => ({ kind: "message", direction, payload, citations }));
  try {
    store?.setItem(KEY, JSON.stringify({ conversationId, items }));
  } catch {
    // Private windows and full storage: the page still works, a reload just starts empty.
  }
}

/**
 * The saved messages of `conversationId`; only the bot's last answer keeps usable buttons. Storage is the visitor's own and
 * may be edited, so every entry is checked against the message schemas; one that fails is dropped.
 */
export function loadHistory(store: KeyValueStore | undefined, conversationId: string): Transcript {
  const empty = emptyTranscript();
  let raw: string | null = null;
  try {
    raw = store?.getItem(KEY) ?? null;
  } catch {
    return empty;
  }
  if (!raw) return empty;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return empty;
  }
  const saved = Saved.safeParse(json);
  if (!saved.success || saved.data.conversationId !== conversationId) return empty;
  const items: TranscriptEntry[] = [];
  for (const item of saved.data.items.slice(-MAX_SAVED_ITEMS)) {
    const m = SavedMessage.safeParse(item);
    if (!m.success) continue;
    items.push({ ...m.data, key: `saved-${items.length}`, live: false });
  }
  // The bot's last answer keeps its buttons after a reload: the conversation is waiting on it.
  const lastIn = items.findLastIndex((i) => i.kind === "message" && i.direction === "in");
  const restored = items.map((i, n) => (n > lastIn && i.kind === "message" ? { ...i, live: true } : i));
  return { ...empty, items: restored, counter: items.length };
}

/** Forgets the saved messages; called when the visitor starts a new conversation. */
export function clearHistory(store: KeyValueStore | undefined): void {
  try {
    store?.removeItem(KEY);
  } catch {
    // Nothing to forget if storage is blocked.
  }
}
