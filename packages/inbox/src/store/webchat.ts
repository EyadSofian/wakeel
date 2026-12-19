import { channelIdentities, inboxMessages, inboxThreads, outboundMessages, type Tx } from "@wakeel/db";
import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";

/**
 * What a website visitor's widget reads (ADR-114 §7): the replies in their own thread, never a
 * note, a system line or another visitor's. Reading a reply is what marks it delivered.
 */
export interface WebChatMessage {
  seq: number;
  author: "customer" | "agent" | "member";
  text: string;
  at: string;
}

export async function readWebChat(
  tx: Tx,
  input: { channelId: string; visitorId: string; afterSeq: number },
): Promise<{ messages: WebChatMessage[]; lastSeq: number }> {
  const [thread] = await tx
    .select({ id: inboxThreads.id })
    .from(inboxThreads)
    .innerJoin(channelIdentities, eq(channelIdentities.id, inboxThreads.identityId))
    .where(and(eq(inboxThreads.channelId, input.channelId), eq(channelIdentities.externalId, input.visitorId)));
  if (!thread) return { messages: [], lastSeq: 0 };
  const rows = await tx
    .select({
      id: inboxMessages.id,
      seq: inboxMessages.seq,
      author: inboxMessages.authorType,
      body: inboxMessages.body,
      at: inboxMessages.createdAt,
      state: outboundMessages.state,
    })
    .from(inboxMessages)
    .leftJoin(outboundMessages, eq(outboundMessages.messageId, inboxMessages.id))
    .where(and(eq(inboxMessages.threadId, thread.id), gt(inboxMessages.seq, input.afterSeq)))
    .orderBy(asc(inboxMessages.seq))
    .limit(100);
  const shown = rows.filter(
    (r) =>
      r.body !== null &&
      (r.author === "customer" ||
        ((r.author === "agent" || r.author === "member") && r.state !== "cancelled" && r.state !== "failed")),
  );
  const outIds = shown.filter((r) => r.author !== "customer" && r.state !== "read").map((r) => r.id);
  if (outIds.length > 0) {
    // The widget fetching a reply is the proof of delivery; it is read when the widget shows it.
    await tx
      .update(outboundMessages)
      .set({ state: "read", updatedAt: sql`now()` })
      .where(
        and(
          inArray(outboundMessages.messageId, outIds),
          inArray(outboundMessages.state, ["queued", "sending", "sent", "delivered"]),
        ),
      );
  }
  return {
    messages: shown.map((r) => ({
      seq: r.seq,
      author: r.author as WebChatMessage["author"],
      text: r.body ?? "",
      at: r.at.toISOString(),
    })),
    lastSeq: rows.at(-1)?.seq ?? input.afterSeq,
  };
}
