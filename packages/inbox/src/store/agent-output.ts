import { type ChannelKind, type Json, newId } from "@wakeel/contracts";
import {
  channelIdentities,
  inboxChannels,
  inboxMessages,
  inboxThreads,
  outboundMessages,
  outboxEvents,
  type Tx,
  threadCycles,
} from "@wakeel/db";
import { and, asc, eq, gt, ne, sql } from "drizzle-orm";
import { CAPABILITIES } from "../capabilities";
import { handoff, responseClocks } from "../cycle";
import { partKey } from "../files";
import { type RenderedBotMessage, renderBotMessage } from "../render";
import { previewText } from "../search";
import { recordOwnership, stateColumns, toState } from "./cycles";
import { workspaceNow } from "./ids";
import { ticketFromHandoff, ticketPayload } from "./ticket-sync";

/**
 * Turns what the agent said into inbox messages (ADR-114 §3). The agent's `outbox_events` are the
 * source; the thread remembers how far it has read (`agent_out_seq`), so running this twice, or
 * from two workers, writes each reply once. Replies are queued for the dispatcher, which cancels
 * them if a person took over in the meantime.
 */

export interface AgentOutput {
  /** New outbound rows for the dispatcher to send. */
  outbound: string[];
  /** The agent handed the thread over to people. */
  handedOff: { reason: string; summary: string } | null;
  messageIds: string[];
}

export async function consumeAgentOutput(tx: Tx, threadId: string, now: Date): Promise<AgentOutput> {
  const result: AgentOutput = { outbound: [], handedOff: null, messageIds: [] };
  const [thread] = await tx.select().from(inboxThreads).where(eq(inboxThreads.id, threadId)).for("update");
  if (!thread?.agentConversationId) return result;
  const [channel] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, thread.channelId));
  if (!channel) return result;
  const events = await tx
    .select()
    .from(outboxEvents)
    .where(
      and(
        eq(outboxEvents.conversationId, thread.agentConversationId),
        gt(outboxEvents.seq, thread.agentOutSeq),
        ne(outboxEvents.ephemeral, true),
      ),
    )
    .orderBy(asc(outboxEvents.seq));
  if (events.length === 0) return result;
  const { captions } = CAPABILITIES[channel.kind as ChannelKind];

  const [cycle] = await tx
    .select()
    .from(threadCycles)
    .where(and(eq(threadCycles.threadId, thread.id), ne(threadCycles.status, "resolved")))
    .for("update");

  let seq = thread.nextSeq;
  let last: string | null = null;
  let lastAt = thread.lastMessageAt;
  let handedOff: AgentOutput["handedOff"] = null;

  for (const event of events) {
    const data = (event.payload as Record<string, Json>)["data"] as Record<string, Json> | undefined;
    if (event.type === "message.created") {
      const message = data?.["message"] as Record<string, Json> | undefined;
      const rendered = message ? renderBotMessage(message["payload"] ?? null) : null;
      if (!rendered) continue;
      // Where a file cannot carry text, the agent's caption is its own message before it.
      const split = rendered.media !== undefined && rendered.body !== "" && !captions;
      const parts: RenderedBotMessage[] = split
        ? [
            { kind: "text", body: rendered.body, options: [] },
            { ...rendered, body: "" },
          ]
        : [rendered];
      for (const [i, part] of parts.entries()) {
        const messageId = newId("imsg");
        await tx.insert(inboxMessages).values({
          id: messageId,
          workspaceId: workspaceNow,
          threadId: thread.id,
          channelId: channel.id,
          cycleId: cycle?.id ?? null,
          seq,
          direction: "outbound",
          authorType: "agent",
          kind: part.kind,
          body: part.body === "" ? null : part.body,
          payload: {
            ...(part.media ? { media: part.media } : {}),
            ...(part.location ? { location: part.location } : {}),
            ...(part.options.length ? { options: part.options } : {}),
            agentEventId: event.id,
          },
        });
        const outboundId = newId("iout");
        await tx.insert(outboundMessages).values({
          id: outboundId,
          workspaceId: workspaceNow,
          messageId,
          threadId: thread.id,
          channelId: channel.id,
          source: "agent",
          clientKey: partKey(`agent:${event.id}`, i),
        });
        result.outbound.push(outboundId);
        result.messageIds.push(messageId);
        seq += 1;
        last = previewText(part.body) ?? `[${part.kind}]`;
        lastAt = now;
      }
    } else if (event.type === "handoff.requested") {
      handedOff = {
        reason: typeof data?.["reason"] === "string" ? data["reason"] : "",
        summary: typeof data?.["summary"] === "string" ? data["summary"] : "",
      };
    }
  }

  if (handedOff && cycle) {
    const r = handoff(toState(cycle));
    if (r.ok) {
      await tx
        .update(threadCycles)
        .set({ ...stateColumns(r.cycle), updatedAt: sql`now()` })
        .where(eq(threadCycles.id, cycle.id));
      await recordOwnership(tx, cycle.id, r.change, null);
      const [identity] = await tx
        .select({ contactId: channelIdentities.contactId })
        .from(channelIdentities)
        .where(eq(channelIdentities.id, thread.identityId));
      const ticket = await ticketFromHandoff(tx, {
        threadId: thread.id,
        contactId: identity?.contactId ?? null,
        botId: channel.botId,
        reason: handedOff.reason,
        summary: handedOff.summary,
        lastWords: thread.lastDirection === "inbound" ? thread.preview : null,
        channelName: channel.name,
      });
      await tx.insert(inboxMessages).values({
        id: newId("imsg"),
        workspaceId: workspaceNow,
        threadId: thread.id,
        channelId: channel.id,
        cycleId: cycle.id,
        seq,
        direction: "outbound",
        authorType: "system",
        kind: "system",
        body: handedOff.summary || handedOff.reason || "handoff",
        payload: {
          event: "handoff",
          reason: handedOff.reason,
          summary: handedOff.summary,
          ...ticketPayload(ticket),
        },
      });
      seq += 1;
      result.handedOff = handedOff;
    }
  }

  if (result.outbound.length > 0 && cycle) {
    const clocks = responseClocks(
      { firstResponseAt: cycle.firstResponseAt, firstHumanReplyAt: cycle.firstHumanReplyAt },
      "agent",
      now,
    );
    await tx.update(threadCycles).set({ firstResponseAt: clocks.firstResponseAt }).where(eq(threadCycles.id, cycle.id));
  }

  const lastEventSeq = events.at(-1)?.seq ?? thread.agentOutSeq;
  await tx
    .update(inboxThreads)
    .set({
      nextSeq: seq,
      agentOutSeq: lastEventSeq,
      ...(last !== null ? { preview: last, lastDirection: "outbound", lastMessageAt: lastAt ?? now } : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(inboxThreads.id, thread.id));
  return result;
}
