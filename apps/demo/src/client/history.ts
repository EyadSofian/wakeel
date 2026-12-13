import { BotMessagePayload, Citation, UserMessagePayload } from "@wakeel/contracts/browser";
import { emptyTranscript, type Transcript, type TranscriptEntry } from "@wakeel/ui";
import { z } from "zod";

/**
 * The visitor's conversations, kept in their own browser. A reload continues the same conversation
 * on the server, so it shows the same messages; starting a new one keeps the old ones, so the visitor
 * can open any of them again and carry on. Only finished messages are kept; errors, notices and text
 * still being written are not.
 */
const KEY = "wakeel-demo-chats";
/** Before past conversations were kept: the current conversation only. Read once, then replaced. */
const LEGACY_KEY = "wakeel-demo-history";
/** Enough for a long demo; the newest are kept. */
export const MAX_SAVED_ITEMS = 120;
/** How many conversations are kept; the least recently used go first. */
export const MAX_CHATS = 12;
const TITLE_CHARS = 80;

type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type Mode = "customer" | "admin";
export type ChatIds = { conversationId: string; userId: string; mode?: Mode };

/** One kept conversation, as the list of past conversations shows it. */
export type ChatSummary = ChatIds & {
  /** The visitor's first message. */
  title: string;
  /** When a message was last added, in ms since the epoch. */
  updatedAt: number;
  messages: number;
};

const SavedMessage = z.object({
  kind: z.literal("message"),
  direction: z.enum(["in", "out"]),
  payload: z.union([BotMessagePayload, UserMessagePayload]),
  citations: z.array(Citation).default([]),
});
const DemoId = z.string().startsWith("demo_");
const SavedChat = z.object({
  conversationId: DemoId,
  userId: DemoId,
  mode: z.enum(["customer", "admin"]).optional(),
  title: z.string().max(TITLE_CHARS + 1),
  updatedAt: z.number(),
  items: z.array(z.unknown()),
});
type SavedChat = z.infer<typeof SavedChat>;
const Legacy = z.object({ conversationId: z.string(), items: z.array(z.unknown()) });

function read(store: KeyValueStore | undefined, key: string): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

/** Every kept conversation that still parses, newest first. Storage is the visitor's own and may be edited. */
function chats(store: KeyValueStore | undefined): SavedChat[] {
  const json = read(store, KEY);
  if (!Array.isArray(json)) return [];
  return json
    .map((c) => SavedChat.safeParse(c))
    .flatMap((r) => (r.success ? [r.data] : []))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Writes the list, dropping the oldest conversations while the browser says it is full. */
function write(store: KeyValueStore | undefined, list: SavedChat[]): void {
  if (list.length === 0) {
    try {
      store?.removeItem(KEY);
    } catch {
      // Nothing to forget if storage is blocked.
    }
    return;
  }
  for (let keep = Math.min(list.length, MAX_CHATS); keep >= 1; keep--) {
    try {
      store?.setItem(KEY, JSON.stringify(list.slice(0, keep)));
      return;
    } catch {
      // Full or blocked: try with fewer, and give up quietly; the page works without it.
    }
  }
}

/** The visitor's words as a title: a reply's quote is left out, and a picked button is its label. */
function titleOf(items: readonly { direction: string; payload: unknown }[]): string {
  const first = items.find((i) => i.direction === "in")?.payload as
    | { type: string; text?: string; label?: string; value?: string }
    | undefined;
  const text = (first?.type === "postback" ? (first.label ?? first.value) : first?.text) ?? "";
  const words = text
    .replace(/^↩️ ردًا على: «[\s\S]*?»\s*/u, "")
    .replace(/\s+/g, " ")
    .trim();
  return words.length > TITLE_CHARS ? `${words.slice(0, TITLE_CHARS)}…` : words;
}

/**
 * Keeps the finished messages of the conversation `ids` names. A conversation with no messages yet is
 * not kept, and one that gained none keeps its place in the list. Blocked or full storage is ignored.
 */
export function saveHistory(
  store: KeyValueStore | undefined,
  ids: ChatIds,
  t: Transcript,
  now: number = Date.now(),
): void {
  const items = t.items
    .filter((i): i is Extract<TranscriptEntry, { kind: "message" }> => i.kind === "message")
    .slice(-MAX_SAVED_ITEMS)
    .map(({ direction, payload, citations }) => ({ kind: "message" as const, direction, payload, citations }));
  if (items.length === 0) return;
  const list = chats(store);
  const before = list.find((c) => c.conversationId === ids.conversationId);
  const changed = before === undefined || JSON.stringify(before.items) !== JSON.stringify(items);
  const chat: SavedChat = {
    conversationId: ids.conversationId,
    userId: ids.userId,
    ...(ids.mode ? { mode: ids.mode } : {}),
    title: titleOf(items),
    updatedAt: changed ? now : before.updatedAt,
    items,
  };
  write(
    store,
    [chat, ...list.filter((c) => c.conversationId !== ids.conversationId)].sort((a, b) => b.updatedAt - a.updatedAt),
  );
  try {
    store?.removeItem(LEGACY_KEY);
  } catch {
    // Blocked storage: nothing was kept there either.
  }
}

/**
 * The kept messages of `conversationId`; only the bot's last answer keeps usable buttons. Every entry
 * is checked against the message schemas; one that fails is dropped.
 */
export function loadHistory(store: KeyValueStore | undefined, conversationId: string): Transcript {
  const empty = emptyTranscript();
  let saved: unknown[] | undefined = chats(store).find((c) => c.conversationId === conversationId)?.items;
  if (!saved) {
    const legacy = Legacy.safeParse(read(store, LEGACY_KEY));
    if (legacy.success && legacy.data.conversationId === conversationId) saved = legacy.data.items;
  }
  if (!saved) return empty;
  const items: TranscriptEntry[] = [];
  for (const item of saved.slice(-MAX_SAVED_ITEMS)) {
    const m = SavedMessage.safeParse(item);
    if (!m.success) continue;
    items.push({ ...m.data, key: `saved-${items.length}`, live: false });
  }
  // The bot's last answer keeps its buttons after a reload: the conversation is waiting on it.
  const lastIn = items.findLastIndex((i) => i.kind === "message" && i.direction === "in");
  const restored = items.map((i, n) => (n > lastIn && i.kind === "message" ? { ...i, live: true } : i));
  return { ...empty, items: restored, counter: items.length };
}

/** The kept conversations, newest first, for the list of past conversations. */
export function listChats(store: KeyValueStore | undefined): ChatSummary[] {
  return chats(store).map(({ items, ...c }) => ({ ...c, messages: items.length }));
}

/** Forgets one conversation. */
export function forgetChat(store: KeyValueStore | undefined, conversationId: string): void {
  write(
    store,
    chats(store).filter((c) => c.conversationId !== conversationId),
  );
}
