import { emptyState, type InboxMessageKind, type Json, newId } from "@wakeel/contracts";
import {
  channelIdentities,
  ensureConversation,
  findAgentDraft,
  getBot,
  getBridgeConversation,
  inboxAttachments,
  inboxChannels,
  inboxMessages,
  inboxThreads,
  insertInbound,
  insertUserMessage,
  type StoredInbound,
  type Tx,
  upsertEndUser,
  workspaceBlock,
} from "@wakeel/db";
import { asc, eq, sql } from "drizzle-orm";
import { toAgentPayload } from "../render";

/**
 * The seam between the inbox and the agent runtime (ADR-114 §3). The inbox is a Bridge client: it
 * writes the customer's message into the channel's internal connection exactly as the public
 * Bridge inbound path does, and the turn worker answers as it would for any other connection. Only
 * the first call here can fail for a business reason; the reasons are returned, never thrown, so a
 * thread whose agent cannot answer simply stays with people.
 */

export type ForwardSkipped = "no_agent" | "bot_not_published" | "workspace_blocked";

export type ForwardResult = { forwarded: true; event: StoredInbound } | { forwarded: false; skipped: ForwardSkipped };

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");

export async function forwardToAgent(
  tx: Tx,
  input: { threadId: string; messageId: string; now: Date },
): Promise<ForwardResult> {
  const [thread] = await tx.select().from(inboxThreads).where(eq(inboxThreads.id, input.threadId));
  if (!thread) return { forwarded: false, skipped: "no_agent" };
  const [channel] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, thread.channelId));
  if (!channel?.botId || !channel.bridgeConnectionId) return { forwarded: false, skipped: "no_agent" };
  const [identity] = await tx.select().from(channelIdentities).where(eq(channelIdentities.id, thread.identityId));
  const [message] = await tx.select().from(inboxMessages).where(eq(inboxMessages.id, input.messageId));
  if (!identity || !message) return { forwarded: false, skipped: "no_agent" };

  if ((await workspaceBlock(tx, input.now)) !== undefined) return { forwarded: false, skipped: "workspace_blocked" };
  const bot = await getBot(tx, channel.botId);
  if (!bot.publishedVersionId) return { forwarded: false, skipped: "bot_not_published" };

  // The end user is the channel identity: the agent sees the customer's name and number as user
  // attributes (ADR-107), and the same customer on the same channel is the same user.
  const user = await upsertEndUser(tx, {
    connectionId: channel.bridgeConnectionId,
    botId: channel.botId,
    externalId: identity.id,
    patch: {
      ...(identity.displayName ? { name: identity.displayName } : {}),
      ...(identity.phoneE164 ? { phone: identity.phoneE164 } : {}),
      ...(identity.email ? { email: identity.email } : {}),
      channel: channel.kind,
    },
  });
  const conversation =
    (thread.agentConversationId ? await getBridgeConversation(tx, thread.agentConversationId) : undefined) ??
    (await ensureConversation(tx, {
      connectionId: channel.bridgeConnectionId,
      botId: channel.botId,
      endUserId: user.id,
      externalId: thread.id,
      mode: "live",
      state: emptyState() as unknown as Record<string, Json>,
      stateBytes: bytes(emptyState()),
      versionId: bot.publishedVersionId,
    }));
  if (thread.agentConversationId !== conversation.id) {
    await tx.update(inboxThreads).set({ agentConversationId: conversation.id }).where(eq(inboxThreads.id, thread.id));
  }

  const payload = toAgentPayload({
    kind: message.kind as InboxMessageKind,
    body: message.body,
    payload: message.payload as Record<string, Json>,
    files: await tx
      .select({ fileName: inboxAttachments.fileName, understanding: inboxAttachments.understanding })
      .from(inboxAttachments)
      .where(eq(inboxAttachments.messageId, message.id))
      .orderBy(asc(inboxAttachments.createdAt), asc(inboxAttachments.id)),
  });
  // The inbox gives the agent a message only when the agent has the conversation again. A step-built
  // bot stays silent after its handoff until it is told so; a written agent needs no telling.
  if (conversation.status === "handed_off" && !(await findAgentDraft(tx, channel.botId))) {
    await insertInbound(tx, {
      conversationId: conversation.id,
      kind: "handoff_release",
      payload: { turnId: newId("turn"), note: "A person finished with the customer." },
    });
  }
  const turnId = newId("turn");
  const stored = await insertUserMessage(tx, {
    conversationId: conversation.id,
    payload,
    type: String(payload["type"]),
    ...(message.providerMessageId ? { externalId: message.providerMessageId.slice(0, 255) } : {}),
  });
  const event = await insertInbound(tx, {
    conversationId: conversation.id,
    kind: "message",
    payload: {
      message: payload,
      turnId,
      response: { conversationId: conversation.id, userId: user.id, messageId: stored.id, turnId, status: "queued" },
    },
  });
  return { forwarded: true, event };
}

/**
 * After a person pressed Resume AI: if the agent had handed the conversation over, release it,
 * telling the agent what people said meanwhile so it does not repeat or contradict them.
 */
export async function releaseAgentHandoff(
  tx: Tx,
  input: { agentConversationId: string | null; note: string },
): Promise<StoredInbound | undefined> {
  if (!input.agentConversationId) return undefined;
  const conversation = await getBridgeConversation(tx, input.agentConversationId);
  if (!conversation || conversation.status !== "handed_off") return undefined;
  return insertInbound(tx, {
    conversationId: conversation.id,
    kind: "handoff_release",
    payload: { turnId: newId("turn"), note: input.note.slice(0, 4000) },
  });
}

/** Marks that a person took part, so the next `forwardToAgent` is skipped by the handler rules. */
export async function touchThread(tx: Tx, threadId: string): Promise<void> {
  await tx.update(inboxThreads).set({ updatedAt: sql`now()` }).where(eq(inboxThreads.id, threadId));
}
