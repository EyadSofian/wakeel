import { API_VERSION, type BridgeEvent, MessageDeltaEvent, newId } from "@wakeel/contracts";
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
    data: { key: delta.key, index: delta.index, text: delta.text },
  });
}
