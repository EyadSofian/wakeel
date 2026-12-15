import { API_VERSION, type BridgeEvent, MessageDeltaEvent, newId, TypingEvent } from "@wakeel/contracts";
import { z } from "zod";
import type { EnvelopeContext } from "./envelope";

/**
 * Partial reply text (ADR-062). The worker publishes the text of a message the model is still
 * writing on a Redis channel per conversation; the API's SSE handler adds the envelope and writes it
 * as an ephemeral `message.delta`. Nothing here touches the outbox, so webhooks never see it.
 */

/** The Redis channel a conversation's partial text is published on. */
export const conversationDeltasChannel = (conversationId: string): string => `conversation-deltas:${conversationId}`;

const Delta = z.object({
  turnId: z.string().min(1),
  key: MessageDeltaEvent.shape.data.shape.key,
  index: MessageDeltaEvent.shape.data.shape.index,
  text: MessageDeltaEvent.shape.data.shape.text,
  image: MessageDeltaEvent.shape.data.shape.image,
  cards: MessageDeltaEvent.shape.data.shape.cards,
});
export type Delta = z.infer<typeof Delta>;

/** The Redis message for one delta. */
export function deltaMessage(delta: Delta): string {
  return JSON.stringify(delta);
}

/** Reads a Redis message back; anything malformed is dropped (deltas are best-effort). */
export function parseDeltaMessage(raw: string): Delta | undefined {
  try {
    const parsed = Delta.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The SSE event for a delta: ephemeral, no `seq`, a fresh id (it is never retried or stored). */
export function toDeltaEvent(delta: Delta, ctx: EnvelopeContext, now: Date): BridgeEvent {
  return MessageDeltaEvent.parse({
    id: newId("evt"),
    apiVersion: API_VERSION,
    createdAt: now.toISOString(),
    connectionId: ctx.connectionId,
    botId: ctx.botId,
    conversation: ctx.conversation,
    user: ctx.user,
    turnId: delta.turnId,
    ephemeral: true,
    type: "message.delta",
    data: {
      key: delta.key,
      index: delta.index,
      text: delta.text,
      ...(delta.image ? { image: delta.image } : {}),
      ...(delta.cards ? { cards: delta.cards } : {}),
    },
  });
}

/**
 * What the bot is doing while it types (ADR-067), on the same channel as the partial text: the API
 * writes it as an SSE-only `typing` event with `activity`. Like a delta it is never stored, so a
 * webhook receiver never sees it.
 */
const Activity = z.object({
  turnId: z.string().min(1),
  activity: z.enum(["thinking", "looking_up"]),
});
export type Activity = z.infer<typeof Activity>;

/** The Redis message for one activity change. */
export function activityMessage(activity: Activity): string {
  return JSON.stringify({ kind: "activity", ...activity });
}

/** Reads an activity message back; a delta or anything malformed is `undefined`. */
export function parseActivityMessage(raw: string): Activity | undefined {
  try {
    const json = JSON.parse(raw) as { kind?: unknown };
    if (json?.kind !== "activity") return undefined;
    const parsed = Activity.safeParse(json);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** The SSE event for an activity: a `typing` that is on, ephemeral, with a fresh id. */
export function toActivityEvent(activity: Activity, ctx: EnvelopeContext, now: Date): BridgeEvent {
  return TypingEvent.parse({
    id: newId("evt"),
    apiVersion: API_VERSION,
    createdAt: now.toISOString(),
    connectionId: ctx.connectionId,
    botId: ctx.botId,
    conversation: ctx.conversation,
    user: ctx.user,
    turnId: activity.turnId,
    ephemeral: true,
    type: "typing",
    data: { state: "on", activity: activity.activity },
  });
}
