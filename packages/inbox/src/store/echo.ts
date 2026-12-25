import { newId } from "@wakeel/contracts";
import { channelIdentities, inboxMessages, inboxThreads, outboundMessages, type Tx, threadCycles } from "@wakeel/db";
import { and, eq, inArray, lte, ne, sql } from "drizzle-orm";
import { responseClocks } from "../cycle";
import { contactSearchText, previewText } from "../search";
import { workspaceNow } from "./ids";
import type { InboundCustomer, InboundMessageInput } from "./ingest";
import { insertAttachments } from "./media";

/**
 * Something the business sent from outside Wakeelk (a Business App echo, a message typed in
 * Messenger itself): kept in the thread as the business's, never re-sent, and it stops the agent
 * the same way a member's reply does (ADR-113 §3).
 */
export async function recordEcho(
  tx: Tx,
  input: { channelId: string; to: InboundCustomer; message: InboundMessageInput; now: Date },
): Promise<{ threadId: string; messageId: string; duplicate: boolean; attachmentIds: string[] } | null> {
  await tx
    .insert(channelIdentities)
    .values({
      id: newId("cid"),
      workspaceId: workspaceNow,
      channelId: input.channelId,
      externalId: input.to.externalId,
      searchText: contactSearchText({ displayName: input.to.externalId }),
    })
    .onConflictDoNothing({ target: [channelIdentities.channelId, channelIdentities.externalId] });
  const [identity] = await tx
    .select({ id: channelIdentities.id })
    .from(channelIdentities)
    .where(
      and(eq(channelIdentities.channelId, input.channelId), eq(channelIdentities.externalId, input.to.externalId)),
    );
  if (!identity) return null;
  await tx
    .insert(inboxThreads)
    .values({ id: newId("thr"), workspaceId: workspaceNow, channelId: input.channelId, identityId: identity.id })
    .onConflictDoNothing({ target: [inboxThreads.channelId, inboxThreads.identityId] });
  const [thread] = await tx
    .select()
    .from(inboxThreads)
    .where(and(eq(inboxThreads.channelId, input.channelId), eq(inboxThreads.identityId, identity.id)))
    .for("update");
  if (!thread) return null;

  if (input.message.providerMessageId) {
    const [dup] = await tx
      .select({ id: inboxMessages.id })
      .from(inboxMessages)
      .where(
        and(
          eq(inboxMessages.channelId, input.channelId),
          eq(inboxMessages.providerMessageId, input.message.providerMessageId),
        ),
      );
    // Our own sends come back as echoes carrying the id we stored: already ours, nothing to add.
    if (dup) return { threadId: thread.id, messageId: dup.id, duplicate: true, attachmentIds: [] };
  }

  const [live] = await tx
    .select()
    .from(threadCycles)
    .where(and(eq(threadCycles.threadId, thread.id), ne(threadCycles.status, "resolved")))
    .for("update");
  if (live) {
    const clocks = responseClocks(
      { firstResponseAt: live.firstResponseAt, firstHumanReplyAt: live.firstHumanReplyAt },
      "business_app",
      input.now,
    );
    await tx
      .update(threadCycles)
      .set({
        aiPaused: true,
        handler: live.handler === "ai" ? "unassigned" : live.handler,
        firstResponseAt: clocks.firstResponseAt,
        firstHumanReplyAt: clocks.firstHumanReplyAt,
        updatedAt: sql`now()`,
      })
      .where(eq(threadCycles.id, live.id));
  }
  const messageId = newId("imsg");
  await tx.insert(inboxMessages).values({
    id: messageId,
    workspaceId: workspaceNow,
    threadId: thread.id,
    channelId: input.channelId,
    cycleId: live?.id ?? null,
    seq: thread.nextSeq,
    direction: "outbound",
    authorType: "business_app",
    kind: input.message.kind,
    body: input.message.body,
    providerMessageId: input.message.providerMessageId ?? null,
    payload: input.message.payload ?? {},
    createdAt: input.message.sentAt,
  });
  const attachmentIds = await insertAttachments(tx, messageId, input.message.attachments ?? []);
  await tx
    .update(inboxThreads)
    .set({
      nextSeq: thread.nextSeq + 1,
      lastMessageAt: input.now,
      lastDirection: "outbound",
      preview: previewText(input.message.body) ?? `[${input.message.kind}]`,
      updatedAt: sql`now()`,
    })
    .where(eq(inboxThreads.id, thread.id));
  return { threadId: thread.id, messageId, duplicate: false, attachmentIds };
}

/** Everything we sent to this customer before `watermark` has been read (Messenger, Instagram). */
export async function applyReadWatermark(
  tx: Tx,
  input: { channelId: string; customerExternalId: string; watermark: Date },
): Promise<string | null> {
  const [row] = await tx
    .select({ id: inboxThreads.id })
    .from(inboxThreads)
    .innerJoin(channelIdentities, eq(channelIdentities.id, inboxThreads.identityId))
    .where(
      and(eq(inboxThreads.channelId, input.channelId), eq(channelIdentities.externalId, input.customerExternalId)),
    );
  if (!row) return null;
  await tx
    .update(outboundMessages)
    .set({ state: "read", updatedAt: sql`now()` })
    .where(
      and(
        eq(outboundMessages.threadId, row.id),
        inArray(outboundMessages.state, ["sent", "delivered"]),
        lte(outboundMessages.createdAt, input.watermark),
      ),
    );
  return row.id;
}
