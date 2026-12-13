import {
  type BotMessagePayload,
  type BridgeEvent,
  type CardBody,
  type Citation,
  ERRORS,
  type TypingActivity,
  type UserMessagePayload,
} from "@wakeel/contracts/browser";
import { settledText } from "./parse-markdown";

/**
 * A Bridge conversation's transcript as pure data, shared by the Studio emulator (task 4.6) and the
 * demo chat page (ADR-061): user messages appear at once, bot output comes from the turn's Bridge
 * events as SSE delivers them. Free of React and of the network so the reducer can be tested alone.
 */
export type TranscriptEntry =
  | {
      kind: "message";
      key: string;
      direction: "in" | "out";
      payload: BotMessagePayload | UserMessagePayload;
      citations: Citation[];
      /** The newest turn's bot messages have usable buttons; earlier ones are history. */
      live: boolean;
      /**
       * The key of the partial this message replaced (ADR-091). Render the message under this key
       * so the bubble that was streaming stays mounted and finishes its reveal instead of being
       * swapped for a new one.
       */
      streamKey?: string;
    }
  | { kind: "error"; key: string; code: string; title: string; fix: string; turnId: string | undefined }
  | { kind: "handoff"; key: string; reason: string }
  | { kind: "ended"; key: string; reason: string }
  | {
      kind: "footer";
      key: string;
      durationMs: number;
      status: string;
      turnId: string | undefined;
      /**
       * What the person waited, measured where they are: from sending to the first words, and to
       * the turn's end. Present only when the caller passed the clock (`startTurn(t, now)`).
       */
      waited?: { firstMs?: number; totalMs: number };
    }
  /** The request itself failed (network, validation, permission): the API's problem document. */
  | { kind: "problem"; key: string; title: string; fix: string }
  /**
   * A bot text message still being written (ADR-062). Rendered like a bot text bubble; the final
   * `message.created` takes its place. `key` is the delta's `<turnId>:<iteration>:<index>`. With
   * `image` it is a finished picture (ADR-070), shown at once; `text` is its caption.
   *
   * With `cards` it is the slot under a message for its page cards (ADR-093): its own entry, keyed
   * `<message key>#cards` and placed right after the text, so the text above never moves when the
   * cards arrive, and the stored card message that replaces it keeps the same render key.
   */
  | {
      kind: "partial";
      key: string;
      text: string;
      image?: { url: string; alt?: string | undefined };
      cards?: CardBody[];
    };

export interface Transcript {
  items: TranscriptEntry[];
  /** A turn is in flight: from the user's message until `turn.completed` (or a failed request). */
  running: boolean;
  typing: boolean;
  /** What the bot is doing while it types (ADR-067), when the server says; reset with each turn. */
  activity?: TypingActivity;
  /** When this turn was sent and when its first words arrived, on the caller's clock (ms). */
  clock?: { sentAt: number; firstAt?: number };
  /** The conversation's status as the events tell it. */
  status: "active" | "handed_off" | "ended";
  /** Event ids already applied; SSE, retries and replays may repeat one. */
  seen: ReadonlySet<string>;
  /** Local ids for user messages. */
  counter: number;
}

export const emptyTranscript = (): Transcript => ({
  items: [],
  running: false,
  typing: false,
  status: "active",
  seen: new Set(),
  counter: 0,
});

/** The builder's message, shown before the API has answered. */
export function userMessage(t: Transcript, text: string): Transcript {
  return appendUser(t, { type: "text", text, format: "plain" });
}

/** A picked button or dropdown option, shown as the user's bubble with its label. */
export function userPostback(t: Transcript, value: string, label: string): Transcript {
  return appendUser(t, { type: "postback", value, label });
}

function appendUser(t: Transcript, payload: UserMessagePayload): Transcript {
  const items = t.items.map((i) => (i.kind === "message" && i.live ? { ...i, live: false } : i));
  const counter = t.counter + 1;
  return {
    ...t,
    counter,
    items: [
      ...items,
      { kind: "message", key: `local-${counter}`, direction: "in", payload, citations: [], live: false },
    ],
  };
}

/** A turn starts. Pass `now` (ms) to have the turn's footer say how long the person waited. */
export function startTurn(t: Transcript, now?: number): Transcript {
  const { activity: _activity, clock: _clock, ...rest } = t;
  return { ...rest, running: true, typing: false, ...(now !== undefined ? { clock: { sentAt: now } } : {}) };
}

/** The first words of the turn, a partial or a whole message, mark when the waiting ended. */
const firstWords = (t: Transcript, now: number | undefined): Transcript["clock"] =>
  t.clock && t.clock.firstAt === undefined && now !== undefined ? { ...t.clock, firstAt: now } : t.clock;

/** The request failed before or during the turn; the transcript says why and the turn stops. */
export function requestFailed(t: Transcript, problem: { title: string; fix?: string | undefined }): Transcript {
  const counter = t.counter + 1;
  const { activity: _activity, clock: _clock, ...rest } = t;
  return {
    ...rest,
    counter,
    running: false,
    typing: false,
    items: [
      ...withoutPartials(t.items),
      { kind: "problem", key: `problem-${counter}`, title: problem.title, fix: problem.fix ?? "Try again." },
    ],
  };
}

/**
 * What a partial entry shows: a finished picture as the image message it will be (ADR-070), or the
 * text so far with an unfinished Markdown tail held back (ADR-062).
 */
export function partialPayload(entry: Extract<TranscriptEntry, { kind: "partial" }>): BotMessagePayload {
  const [first] = entry.cards ?? [];
  if (first && entry.cards)
    return entry.cards.length === 1 ? { type: "card", ...first } : { type: "carousel", items: entry.cards };
  if (entry.image)
    return {
      type: "image",
      url: entry.image.url,
      ...(entry.image.alt ? { alt: entry.image.alt } : {}),
      ...(entry.text ? { caption: entry.text } : {}),
    };
  return { type: "text", text: settledText(entry.text) || "…", format: "markdown" };
}

const withoutPartials = (items: TranscriptEntry[]) => items.filter((i) => i.kind !== "partial");
/** The key to render an entry under: a message keeps the key of the partial it replaced. */
export const renderKey = (entry: TranscriptEntry): string =>
  entry.kind === "message" ? (entry.streamKey ?? entry.key) : entry.key;

/** `<turnId>:<iteration>` of a delta key: one model reply. */
const attemptOf = (key: string) => {
  const base = key.endsWith(CARDS_SLOT) ? key.slice(0, -CARDS_SLOT.length) : key;
  return base.slice(0, base.lastIndexOf(":"));
};

/** ADR-093: the key of the slot for a message's page cards. */
const CARDS_SLOT = "#cards";
const isCardsSlot = (i: TranscriptEntry) => i.kind === "partial" && i.key.endsWith(CARDS_SLOT);
/** Page cards, streaming or stored (ADR-093): drawn under the message before them, not as a new turn. */
export const isPageCardsEntry = (i: TranscriptEntry): boolean =>
  isCardsSlot(i) || (i.kind === "message" && i.direction === "out" && isPageCards(i.payload));

/** A stored card or carousel of knowledge base pages: it takes the place of a cards slot. */
const isPageCards = (p: BotMessagePayload | UserMessagePayload) =>
  (p.type === "card" && p.source?.kind === "kb_page") ||
  (p.type === "carousel" && p.items.every((i) => i.source?.kind === "kb_page"));

/** One Bridge event from the turn's stream. `now` (ms, the caller's clock) times the turn. */
export function applyEvent(t: Transcript, event: BridgeEvent, now?: number): Transcript {
  if (t.seen.has(event.id)) return t;
  // A delta replaces text and is never replayed, so its id need not be kept (ADR-091): a long reply
  // sends hundreds, and copying the set for each would grow with the square of the reply.
  const seen = event.type === "message.delta" ? t.seen : new Set(t.seen).add(event.id);
  const next = { ...t, seen };
  switch (event.type) {
    case "typing": {
      const on = event.data.state === "on" && t.running;
      const activity = on ? (event.data.activity ?? t.activity) : undefined;
      const { activity: _previous, ...rest } = next;
      return { ...rest, typing: on, ...(activity ? { activity } : {}) };
    }
    case "message.delta": {
      if (!t.running) return next;
      const { key, text, image, cards } = event.data;
      // A new model reply (the previous one was rejected and retried) replaces the old partial text.
      let items = t.items.filter((i) => i.kind !== "partial" || attemptOf(i.key) === attemptOf(key));
      const at = items.findIndex((i) => i.kind === "partial" && i.key === key);
      const entry: TranscriptEntry = { kind: "partial", key, text, ...(image ? { image } : {}) };
      items = at === -1 ? [...items, entry] : items.map((i, n) => (n === at ? entry : i));
      if (cards) {
        // The cards go in their own slot right under this message's text (ADR-093 §4).
        const slotKey = `${key}${CARDS_SLOT}`;
        const slot: TranscriptEntry = { kind: "partial", key: slotKey, text: "", cards };
        const own = items.findIndex((i) => i.kind === "partial" && i.key === slotKey);
        if (own !== -1) items = items.map((i, n) => (n === own ? slot : i));
        else {
          const after = items.findIndex((i) => i.kind === "partial" && i.key === key);
          items = [...items.slice(0, after + 1), slot, ...items.slice(after + 1)];
        }
      }
      const clock = firstWords(t, now);
      return { ...next, ...(clock ? { clock } : {}), typing: false, items };
    }
    case "message.created": {
      const m = event.data.message;
      // Every message of the newest turn keeps its buttons: a turn often sends course cards, then a
      // line of text, then choices, and the cards must stay usable. Only earlier turns become history.
      const lastFooter = t.items.findLastIndex((i) => i.kind === "footer");
      const items = t.items.map((i, n) =>
        i.kind === "message" && i.live && n < lastFooter ? { ...i, live: false } : i,
      );
      // The oldest partial bubble is this message being written: the final text takes its place.
      // Page cards take the place of the oldest cards slot instead (ADR-093).
      const cardsMessage = isPageCards(m.payload);
      const at = items.findIndex((i) => i.kind === "partial" && isCardsSlot(i) === cardsMessage);
      const partial = items[at];
      const entry: TranscriptEntry = {
        kind: "message",
        key: m.id,
        direction: "out",
        payload: m.payload,
        citations: m.citations,
        live: true,
        ...(partial ? { streamKey: partial.key } : {}),
      };
      const clock = t.running ? firstWords(t, now) : t.clock;
      return {
        ...next,
        ...(clock ? { clock } : {}),
        typing: false,
        items: at === -1 ? [...items, entry] : items.map((i, n) => (n === at ? entry : i)),
      };
    }
    case "error": {
      const { title, fix } = describeError(event.data.code, event.data.message);
      return {
        ...next,
        typing: false,
        items: [...t.items, { kind: "error", key: event.id, code: event.data.code, title, fix, turnId: event.turnId }],
      };
    }
    case "handoff.requested":
      return {
        ...next,
        status: "handed_off",
        items: [...t.items, { kind: "handoff", key: event.id, reason: event.data.reason }],
      };
    case "conversation.ended":
      return {
        ...next,
        status: "ended",
        items: [...t.items, { kind: "ended", key: event.id, reason: event.data.reason }],
      };
    case "turn.completed": {
      const { activity: _activity, clock, ...done } = next;
      const waited =
        clock && now !== undefined
          ? {
              ...(clock.firstAt !== undefined ? { firstMs: Math.max(0, clock.firstAt - clock.sentAt) } : {}),
              totalMs: Math.max(0, now - clock.sentAt),
            }
          : undefined;
      return {
        ...done,
        running: false,
        typing: false,
        items: [
          ...withoutPartials(t.items),
          {
            kind: "footer",
            key: event.id,
            durationMs: event.data.durationMs,
            status: event.data.status,
            turnId: event.turnId,
            ...(waited ? { waited } : {}),
          },
        ],
      };
    }
  }
}

/**
 * The title and fix for an error event, from `errors.ts`. Error events carry no parameters, so a
 * title with a `{placeholder}` gives way to the event's own message, which names the specifics.
 */
export function describeError(code: string, message: string): { title: string; fix: string } {
  const known = (ERRORS as Record<string, { title: string; fix: string } | undefined>)[code];
  if (!known) return { title: message, fix: "Open the trace to see where it failed." };
  const hasParams = (s: string) => /\{[a-zA-Z]+\}/.test(s);
  return {
    title: hasParams(known.title) ? message : known.title,
    fix: hasParams(known.fix) ? "Open the trace to see where it failed." : known.fix,
  };
}
