import { activityMessage, conversationDeltasChannel, deltaMessage } from "@wakeel/bridge";
import type { CardBody } from "@wakeel/contracts";

/**
 * At most one partial-text publish per message in this window (ADR-062, ADR-091). Short enough that
 * the client can show the text as a steady flow with little lag; the window grows with the text
 * (each delta carries the whole message so far), so a long report still costs bounded bytes.
 */
export const DELTA_MIN_INTERVAL_MS = 50;
export const DELTA_MAX_INTERVAL_MS = 250;
/** Characters of text per millisecond of window: 1,600 characters still go every 50 ms. */
const CHARS_PER_MS = 32;

/** The window for a message whose text so far is `length` characters long. */
export function deltaInterval(length: number): number {
  return Math.min(DELTA_MAX_INTERVAL_MS, Math.max(DELTA_MIN_INTERVAL_MS, Math.round(length / CHARS_PER_MS)));
}

export type PartialMessage = {
  key: string;
  index: number;
  text: string;
  image?: { url: string; alt?: string };
  /** ADR-093: finished page cards under this message; they always go at once, like a picture. */
  cards?: CardBody[];
};

export interface DeltaClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: never): void;
}

export interface DeltaPublisher {
  /**
   * The engine's `partial` port: the whole text so far of the message being written, or a finished
   * picture (ADR-070), which always goes at once.
   */
  partial(p: PartialMessage): void;
  /** What the node is doing (ADR-067); sent at once when it changes, never throttled. */
  activity(activity: "thinking" | "looking_up"): void;
  /** Sends what is pending now, without waiting for the window to end. */
  flush(): void;
  /** Sends what is still pending; later calls are ignored. Call when the step ends. */
  close(): void;
}

/**
 * Publishes a turn's partial reply text on the conversation's Redis delta channel, which the API's
 * SSE handler turns into `message.delta` events (ADR-062). The first text of a message goes at
 * once, then at most one per `deltaInterval`, and the latest text always goes: when the window ends, when
 * the next message starts, and on close. Publishing is best-effort; a failure is reported, never
 * thrown into the turn.
 */
export function createDeltaPublisher(opts: {
  conversationId: string;
  turnId: string;
  publish: (channel: string, message: string) => Promise<void>;
  clock: DeltaClock;
  onError: (err: unknown) => void;
}): DeltaPublisher {
  const channel = conversationDeltasChannel(opts.conversationId);
  let pending: PartialMessage | undefined;
  let lastKey: string | undefined;
  let lastCards = 0;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let timer: unknown;
  let closed = false;
  let lastActivity: "thinking" | "looking_up" | undefined;

  const send = (p: PartialMessage) => {
    lastKey = p.key;
    lastCards = p.cards?.length ?? 0;
    lastSentAt = opts.clock.now();
    opts.publish(channel, deltaMessage({ turnId: opts.turnId, ...p })).catch((err: unknown) => opts.onError(err));
  };
  const flush = () => {
    if (timer !== undefined) opts.clock.clearTimeout(timer as never);
    timer = undefined;
    if (pending) send(pending);
    pending = undefined;
  };

  return {
    partial(p) {
      if (closed) return;
      if (lastKey !== undefined && p.key !== lastKey) flush();
      const wait = lastSentAt + deltaInterval(p.text.length) - opts.clock.now();
      // A new card is a finished block: it goes at once, like a new message (ADR-093 §4).
      const newCards = (p.cards?.length ?? 0) !== lastCards;
      if (p.key !== lastKey || wait <= 0 || newCards) {
        pending = undefined;
        if (timer !== undefined) opts.clock.clearTimeout(timer as never);
        timer = undefined;
        send(p);
        return;
      }
      pending = p;
      timer ??= opts.clock.setTimeout(flush, wait);
    },
    activity(activity) {
      if (closed || activity === lastActivity) return;
      lastActivity = activity;
      opts
        .publish(channel, activityMessage({ turnId: opts.turnId, activity }))
        .catch((err: unknown) => opts.onError(err));
    },
    flush() {
      if (!closed) flush();
    },
    close() {
      if (closed) return;
      flush();
      closed = true;
    },
  };
}
