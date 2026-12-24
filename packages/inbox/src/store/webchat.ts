import {
  channelIdentities,
  files,
  inboxAttachments,
  inboxMessages,
  inboxThreads,
  outboundMessages,
  type Tx,
} from "@wakeel/db";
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
  /** Pictures and files, as the widget already shows a desk's (ADR-133 §2). */
  images?: string[];
  files?: { name: string; url: string }[];
}

/** Signs a stored file's address for the visitor; absent, a file is shown by its name alone. */
export type SignFile = (key: string, name: string) => Promise<string>;

/** The picture or file an agent sent by address rather than as a stored file. */
function linkOf(payload: unknown): { url: string; name: string } | null {
  const media = (payload as { media?: { url?: unknown; name?: unknown } } | null)?.media;
  if (typeof media?.url !== "string") return null;
  return { url: media.url, name: typeof media.name === "string" ? media.name : "" };
}

export async function readWebChat(
  tx: Tx,
  input: { channelId: string; visitorId: string; afterSeq: number },
  sign?: SignFile,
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
      kind: inboxMessages.kind,
      payload: inboxMessages.payload,
      fileKey: files.key,
      fileName: files.name,
      at: inboxMessages.createdAt,
      state: outboundMessages.state,
    })
    .from(inboxMessages)
    .leftJoin(outboundMessages, eq(outboundMessages.messageId, inboxMessages.id))
    .leftJoin(inboxAttachments, eq(inboxAttachments.messageId, inboxMessages.id))
    .leftJoin(files, eq(files.id, inboxAttachments.fileId))
    .where(and(eq(inboxMessages.threadId, thread.id), gt(inboxMessages.seq, input.afterSeq)))
    .orderBy(asc(inboxMessages.seq))
    .limit(100);
  const shown = rows.filter(
    (r) =>
      (r.body !== null || r.fileKey !== null || linkOf(r.payload) !== null) &&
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
    messages: await Promise.all(
      shown.map(async (r) => {
        const name = r.fileName ?? "";
        const link = linkOf(r.payload);
        const url = r.fileKey ? await sign?.(r.fileKey, name) : link?.url;
        const lost = r.fileKey !== null && !url ? name : "";
        return {
          seq: r.seq,
          author: r.author as WebChatMessage["author"],
          text: [r.body ?? "", lost].filter(Boolean).join("\n"),
          at: r.at.toISOString(),
          ...(url && r.kind === "image" ? { images: [url] } : {}),
          ...(url && r.kind !== "image" ? { files: [{ name: name || link?.name || url, url }] } : {}),
        };
      }),
    ),
    lastSeq: rows.at(-1)?.seq ?? input.afterSeq,
  };
}
