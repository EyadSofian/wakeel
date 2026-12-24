import {
  AppError,
  type ChannelKind,
  type CreateInboxAttachmentRequest,
  type InboxAttachment,
  newId,
} from "@wakeel/contracts";
import {
  assertWithinPlan,
  createFile,
  deleteFile,
  type FileRecord,
  files,
  getFile,
  inboxAttachments,
  inboxChannels,
  inboxMessages,
  inboxThreads,
  markFileReady,
  type Tx,
  threadCycles,
} from "@wakeel/db";
import { and, asc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { baseMime, fileKind, refuseFile } from "../files";
import { type ForwardSkipped, forwardToAgent } from "./agent";
import { workspaceNow } from "./ids";
import { handOffToPeople } from "./ops";

/**
 * Files in the inbox (ADR-133). A customer's file is a row that waits to be fetched; a member's file is
 * a row that waits for the reply that will carry it. Either way the bytes live under a `files` row,
 * so the key is made here and storage is counted once.
 */

export type AttachmentRow = typeof inboxAttachments.$inferSelect;

export const toAttachment = (a: AttachmentRow): InboxAttachment => ({
  id: a.id as InboxAttachment["id"],
  fileName: a.fileName,
  mimeType: a.mimeType,
  sizeBytes: a.sizeBytes,
  status: a.status as InboxAttachment["status"],
  understanding: a.understanding,
});

export interface InboundAttachment {
  fileName?: string;
  mimeType: string;
  sizeBytes?: number;
  providerMediaId?: string;
  url?: string;
}

/** Records what the customer sent, to be fetched by the media job. */
export async function insertAttachments(
  tx: Tx,
  messageId: string,
  attachments: readonly InboundAttachment[],
): Promise<string[]> {
  const ids: string[] = [];
  for (const a of attachments) {
    const id = newId("iatt");
    await tx.insert(inboxAttachments).values({
      id,
      workspaceId: workspaceNow,
      messageId,
      fileName: a.fileName?.slice(0, 255) ?? null,
      mimeType: a.mimeType.slice(0, 255),
      sizeBytes: a.sizeBytes ?? null,
      providerMediaId: a.providerMediaId ?? null,
      providerUrl: a.url && a.url.length <= 4096 ? a.url : null,
    });
    ids.push(id);
  }
  return ids;
}

// A member's upload -------------------------------------------------------------------------------

const refused = (path: string, code: string, message: string) =>
  new AppError("validation_failed", {}, { errors: [{ path, code, message }] });

/** Announces a file for a reply in this thread, if its channel can send it and the plan has room. */
export async function createUpload(
  tx: Tx,
  input: {
    workspaceId: string;
    threadId: string;
    membershipId: string;
    userId: string | null;
    request: CreateInboxAttachmentRequest;
    now: Date;
  },
): Promise<{ attachment: InboxAttachment; file: FileRecord }> {
  const [thread] = await tx
    .select({ kind: inboxChannels.kind })
    .from(inboxThreads)
    .innerJoin(inboxChannels, eq(inboxChannels.id, inboxThreads.channelId))
    .where(eq(inboxThreads.id, input.threadId));
  if (!thread) throw new AppError("not_found");
  const { fileName, sizeBytes } = input.request;
  const mimeType = baseMime(input.request.mimeType);
  const no = refuseFile(thread.kind as ChannelKind, mimeType, sizeBytes);
  if (no?.code === "too_large") throw refused("sizeBytes", no.code, `Choose a file of ${no.maxMb} MB or less`);
  if (no) throw refused("mimeType", no.code, "This channel cannot send this type of file");
  await assertWithinPlan(tx, "storageBytes", sizeBytes, input.now);
  const file = await createFile(tx, {
    workspaceId: input.workspaceId,
    botId: null,
    purpose: "inbox_media",
    name: fileName,
    mime: mimeType,
    size: sizeBytes,
    createdBy: input.userId,
  });
  const [row] = await tx
    .insert(inboxAttachments)
    .values({
      id: newId("iatt"),
      workspaceId: workspaceNow,
      threadId: input.threadId,
      uploadedBy: input.membershipId,
      fileId: file.id,
      fileName,
      mimeType,
      sizeBytes,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return { attachment: toAttachment(row), file };
}

/** An upload of this member's that no reply has taken yet. */
export async function getUpload(
  tx: Tx,
  attachmentId: string,
  membershipId: string,
): Promise<{ row: AttachmentRow; file: FileRecord }> {
  const [row] = await tx
    .select()
    .from(inboxAttachments)
    .where(
      and(
        eq(inboxAttachments.id, attachmentId),
        eq(inboxAttachments.uploadedBy, membershipId),
        isNull(inboxAttachments.messageId),
      ),
    );
  if (!row?.fileId) throw new AppError("not_found");
  return { row, file: await getFile(tx, row.fileId) };
}

/** The bytes arrived and were checked by the caller. */
export async function completeUpload(tx: Tx, row: AttachmentRow): Promise<InboxAttachment> {
  if (row.fileId) await markFileReady(tx, row.fileId);
  const [done] = await tx
    .update(inboxAttachments)
    .set({ status: "stored", processedAt: sql`now()` })
    .where(eq(inboxAttachments.id, row.id))
    .returning();
  if (!done) throw new AppError("not_found");
  return toAttachment(done);
}

/** The uploads a reply carries, locked and in the order asked for; refuses any that are not ready. */
export async function uploadsForReply(
  tx: Tx,
  input: { threadId: string; membershipId: string; ids: readonly string[] },
): Promise<AttachmentRow[]> {
  if (input.ids.length === 0) return [];
  const rows = await tx
    .select()
    .from(inboxAttachments)
    .where(
      and(
        inArray(inboxAttachments.id, [...input.ids]),
        eq(inboxAttachments.threadId, input.threadId),
        eq(inboxAttachments.uploadedBy, input.membershipId),
        eq(inboxAttachments.status, "stored"),
        isNull(inboxAttachments.messageId),
      ),
    )
    .for("update");
  return [...new Set(input.ids)].map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw refused("attachmentIds", "not_ready", "Attach the file again, then send");
    return row;
  });
}

export async function attachToMessage(tx: Tx, attachmentId: string, messageId: string): Promise<void> {
  await tx.update(inboxAttachments).set({ messageId }).where(eq(inboxAttachments.id, attachmentId));
}

// A customer's file -------------------------------------------------------------------------------

/** Attempts before a file is given up, and the wait before each next one. */
const RETRY_SECONDS = [5, 20];
const LEASE_SECONDS = 180;

export interface DueMedia {
  attachment: AttachmentRow;
  message: typeof inboxMessages.$inferSelect;
  channel: typeof inboxChannels.$inferSelect;
}

export async function leaseMedia(tx: Tx, attachmentId: string, now: Date): Promise<DueMedia | null> {
  const [row] = await tx.select().from(inboxAttachments).where(eq(inboxAttachments.id, attachmentId)).for("update");
  if (!row?.messageId || row.status !== "pending" || row.nextAttemptAt > now) return null;
  if (row.leaseUntil && row.leaseUntil > now) return null;
  const [message] = await tx.select().from(inboxMessages).where(eq(inboxMessages.id, row.messageId));
  if (!message) return null;
  const [channel] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, message.channelId));
  if (!channel) return null;
  const [leased] = await tx
    .update(inboxAttachments)
    .set({ leaseUntil: new Date(now.getTime() + LEASE_SECONDS * 1000), attempts: row.attempts + 1 })
    .where(eq(inboxAttachments.id, row.id))
    .returning();
  return leased ? { attachment: leased, message, channel } : null;
}

/** A file row for downloaded bytes; the caller puts the object, then calls `mediaStored`. */
export async function reserveMedia(
  tx: Tx,
  input: { workspaceId: string; attachment: AttachmentRow; mimeType: string; size: number; now: Date },
): Promise<FileRecord> {
  await assertWithinPlan(tx, "storageBytes", input.size, input.now);
  return createFile(tx, {
    workspaceId: input.workspaceId,
    botId: null,
    purpose: "inbox_media",
    name: input.attachment.fileName ?? fileKind(input.mimeType),
    mime: input.mimeType,
    size: input.size,
    createdBy: null,
  });
}

/** Fenced by the attempt: a worker that lost its lease writes nothing. */
export async function mediaStored(tx: Tx, attachment: AttachmentRow, file: FileRecord): Promise<boolean> {
  const done = await tx
    .update(inboxAttachments)
    .set({
      status: "stored",
      fileId: file.id,
      mimeType: file.mime,
      sizeBytes: file.size,
      errorCode: null,
      leaseUntil: null,
    })
    .where(
      and(
        eq(inboxAttachments.id, attachment.id),
        eq(inboxAttachments.attempts, attachment.attempts),
        eq(inboxAttachments.status, "pending"),
      ),
    )
    .returning({ id: inboxAttachments.id });
  if (done.length === 0) return false;
  await markFileReady(tx, file.id);
  return true;
}

/** Records a failed attempt. Returns when to try again, or null when the file was given up. */
export async function mediaFailed(
  tx: Tx,
  attachment: AttachmentRow,
  failure: { code: string; retry: boolean },
  now: Date,
): Promise<Date | null> {
  const wait = failure.retry ? RETRY_SECONDS[attachment.attempts - 1] : undefined;
  const again = wait === undefined ? null : new Date(now.getTime() + wait * 1000);
  await tx
    .update(inboxAttachments)
    .set({
      leaseUntil: null,
      errorCode: failure.code.slice(0, 100),
      ...(again
        ? { nextAttemptAt: again }
        : { status: failure.code === "too_large" ? "too_large" : "failed", processedAt: now }),
    })
    .where(and(eq(inboxAttachments.id, attachment.id), eq(inboxAttachments.attempts, attachment.attempts)));
  return again;
}

/** Nothing more will happen to the file; `understanding` is what a reader made of it, if anything. */
export async function mediaDone(tx: Tx, attachmentId: string, understanding: string | null, now: Date): Promise<void> {
  await tx
    .update(inboxAttachments)
    .set({ processedAt: now, ...(understanding ? { understanding: understanding.slice(0, 8000) } : {}) })
    .where(eq(inboxAttachments.id, attachmentId));
}

// Holding messages for the agent --------------------------------------------------------------------

/** The longest the agent waits for a file to be read (ADR-133 §3). */
export const HOLD_SECONDS = 180;

export async function holdForAgent(tx: Tx, messageId: string, now: Date): Promise<void> {
  await tx
    .update(inboxMessages)
    .set({ agentHoldUntil: new Date(now.getTime() + HOLD_SECONDS * 1000) })
    .where(eq(inboxMessages.id, messageId));
}

export async function hasHeldMessages(tx: Tx, threadId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: inboxMessages.id })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.threadId, threadId), isNotNull(inboxMessages.agentHoldUntil)))
    .limit(1);
  return row !== undefined;
}

/** Gives one message to the agent, or hands the thread to people when the agent cannot answer. */
export async function passToAgent(
  tx: Tx,
  input: { threadId: string; messageId: string; now: Date },
): Promise<{ turn: string } | { skipped: ForwardSkipped }> {
  const forwarded = await forwardToAgent(tx, input);
  if (forwarded.forwarded) return { turn: forwarded.event.conversationId };
  if (forwarded.skipped !== "no_agent") {
    // A code, not a sentence: the Studio says it in the reader's language.
    await handOffToPeople(
      tx,
      input.threadId,
      forwarded.skipped === "workspace_blocked" ? "workspace_blocked" : "agent_not_published",
    );
  }
  return { skipped: forwarded.skipped };
}

/**
 * Gives the agent the held messages whose files are finished or whose time ran out, in order, stopping
 * at the first that must still wait. A thread a person took over meanwhile only drops its holds.
 */
export async function releaseHeld(
  tx: Tx,
  threadId: string,
  now: Date,
): Promise<{ turns: string[]; handedOff: boolean }> {
  const out = { turns: [] as string[], handedOff: false };
  // The same lock `recordInbound` takes, so a message arriving now is either held behind these or after.
  const [thread] = await tx
    .select({ id: inboxThreads.id })
    .from(inboxThreads)
    .where(eq(inboxThreads.id, threadId))
    .for("update");
  if (!thread) return out;
  const held = await tx
    .select({ id: inboxMessages.id, until: inboxMessages.agentHoldUntil })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.threadId, threadId), isNotNull(inboxMessages.agentHoldUntil)))
    .orderBy(asc(inboxMessages.seq));
  for (const message of held) {
    const [waiting] = await tx
      .select({ id: inboxAttachments.id })
      .from(inboxAttachments)
      .where(and(eq(inboxAttachments.messageId, message.id), isNull(inboxAttachments.processedAt)))
      .limit(1);
    if (waiting && message.until && message.until > now) break;
    await tx.update(inboxMessages).set({ agentHoldUntil: null }).where(eq(inboxMessages.id, message.id));
    const [cycle] = await tx
      .select({ handler: threadCycles.handler, aiPaused: threadCycles.aiPaused })
      .from(threadCycles)
      .where(and(eq(threadCycles.threadId, threadId), ne(threadCycles.status, "resolved")));
    if (cycle?.handler !== "ai" || cycle.aiPaused) continue;
    const passed = await passToAgent(tx, { threadId, messageId: message.id, now });
    if ("turn" in passed) out.turns.push(passed.turn);
    else out.handedOff = true;
  }
  out.turns = [...new Set(out.turns)];
  return out;
}

// Cleaning up --------------------------------------------------------------------------------------

/** The object behind an inbox file no message carries, or null when it is in use after all. */
export async function unusedInboxFile(tx: Tx, fileId: string): Promise<{ key: string } | null> {
  const [file] = await tx
    .select({ key: files.key })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.purpose, "inbox_media")))
    .for("update");
  if (!file) return null;
  const [used] = await tx
    .select({ id: inboxAttachments.id })
    .from(inboxAttachments)
    .where(and(eq(inboxAttachments.fileId, fileId), isNotNull(inboxAttachments.messageId)))
    .limit(1);
  return used ? null : file;
}

export async function forgetInboxFile(tx: Tx, fileId: string): Promise<void> {
  await tx.delete(inboxAttachments).where(and(eq(inboxAttachments.fileId, fileId), isNull(inboxAttachments.messageId)));
  await deleteFile(tx, fileId);
}
