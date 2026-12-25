import {
  AppError,
  type ChannelKind,
  type CycleSummary,
  type InboxAttachment,
  type InboxCounts,
  type InboxMessage,
  type InboxView,
  type InternalNote,
  type Json,
  type ThreadDetail,
  type ThreadListQuery,
  type ThreadSummary,
} from "@wakeel/contracts";
import {
  contacts,
  conversations,
  files,
  inboxAttachments,
  inboxMessages,
  inboxThreads,
  internalNotes,
  outboundMessages,
  type Tx,
  threadCycles,
  tickets,
} from "@wakeel/db";
import { normalizeArabic } from "@wakeel/retrieval/arabic";
import { and, asc, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";
import { windowFor } from "../capabilities";
import { searchQuery } from "../search";
import { toContact } from "./contacts";

/**
 * Reads for the inbox screens (ADR-113 §6). One query shapes the list, so a view, its count and its
 * page always agree. A member who cannot see everyone (`seeAll: false`) gets their own threads and
 * the unassigned and agent-held ones, which is what an agent needs to pick work up. `VISIBLE` is
 * that rule, once: the lists, the counts, an opened thread and every action on one all apply it.
 */

export interface Viewer {
  membershipId: string;
  seeAll: boolean;
}

interface Row extends Record<string, unknown> {
  id: string;
  channel_id: string;
  channel_kind: string;
  channel_name: string;
  identity_id: string;
  contact_id: string | null;
  identity_name: string | null;
  external_id: string;
  contact_name: string | null;
  cycle_id: string | null;
  status: string | null;
  handler: string | null;
  owner_member_id: string | null;
  ai_paused: boolean | null;
  snoozed_until: Date | null;
  unread: number;
  preview: string | null;
  last_direction: string | null;
  last_message_at: Date | null;
  last_inbound_at: Date | null;
  has_failed: boolean;
}

const FROM = sql`
  from inbox_threads t
  join inbox_channels ch on ch.id = t.channel_id
  join channel_identities i on i.id = t.identity_id
  left join contacts ct on ct.id = i.contact_id
  left join lateral (
    select * from thread_cycles c where c.thread_id = t.id and c.status <> 'resolved' limit 1
  ) lc on true
`;

/**
 * Whether the viewer may see thread `t` (ADR-113 §6). A resolved thread has no live cycle, so whoever
 * held its last one decides; a thread that never had a cycle is nobody's, so anyone may see it.
 */
const VISIBLE = (viewer: Viewer) =>
  viewer.seeAll
    ? sql`true`
    : sql`not exists (
        select 1 from (
          select c.handler, c.owner_member_id from thread_cycles c
          where c.thread_id = t.id
          order by (c.status <> 'resolved') desc, c.opened_at desc, c.id desc
          limit 1
        ) held
        where held.handler = 'member' and held.owner_member_id is distinct from ${viewer.membershipId})`;

function viewCondition(view: InboxView, viewer: Viewer) {
  return sql`${viewFilter(view, viewer)} and ${VISIBLE(viewer)}`;
}

function viewFilter(view: InboxView, viewer: Viewer) {
  const me = viewer.membershipId;
  switch (view) {
    case "mine":
      return sql`lc.owner_member_id = ${me} and lc.status in ('open', 'pending')`;
    case "unassigned":
      return sql`lc.handler = 'unassigned' and lc.status = 'open'`;
    case "all":
      return sql`lc.id is not null`;
    case "ai":
      return sql`lc.handler = 'ai'`;
    case "snoozed":
      return sql`lc.status = 'snoozed' and (${viewer.seeAll} or lc.owner_member_id = ${me})`;
    case "pending":
      return sql`lc.status = 'pending' and (${viewer.seeAll} or lc.owner_member_id = ${me})`;
    case "resolved":
      return sql`lc.id is null`;
    case "failed_sends":
      return sql`exists (select 1 from outbound_messages o where o.thread_id = t.id and o.state in ('failed', 'unknown'))`;
    case "window_closing":
      return sql`lc.id is not null and ch.kind in ('whatsapp', 'messenger', 'instagram')
        and t.last_inbound_at > now() - interval '24 hours' and t.last_inbound_at <= now() - interval '22 hours'`;
  }
}

const toSummary = (r: Row, now: Date): ThreadSummary => {
  // Raw SQL rows carry timestamps as the driver returns them (text or Date): normalise once.
  const window = windowFor(r.channel_kind as ChannelKind, r.last_inbound_at ? new Date(r.last_inbound_at) : null, now);
  return {
    id: r.id as ThreadSummary["id"],
    channelId: r.channel_id as ThreadSummary["channelId"],
    channelKind: r.channel_kind as ChannelKind,
    channelName: r.channel_name,
    identityId: r.identity_id as ThreadSummary["identityId"],
    contactId: r.contact_id as ThreadSummary["contactId"],
    displayName: r.contact_name ?? r.identity_name ?? r.external_id,
    cycleId: r.cycle_id as ThreadSummary["cycleId"],
    status: (r.status ?? "resolved") as ThreadSummary["status"],
    handler: (r.handler ?? "unassigned") as ThreadSummary["handler"],
    ownerMembershipId: r.owner_member_id as ThreadSummary["ownerMembershipId"],
    aiPaused: r.ai_paused ?? false,
    unread: Number(r.unread),
    preview: r.preview,
    lastDirection: r.last_direction as ThreadSummary["lastDirection"],
    lastMessageAt: r.last_message_at ? new Date(r.last_message_at).toISOString() : null,
    windowState: window.state,
    windowClosesAt: window.closesAt?.toISOString() ?? null,
    snoozedUntil: r.snoozed_until ? new Date(r.snoozed_until).toISOString() : null,
    hasFailedSend: r.has_failed,
  };
};

const SELECT = (viewer: Viewer) => sql`
  select t.id, t.channel_id, ch.kind as channel_kind, ch.name as channel_name, t.identity_id,
    i.contact_id, i.display_name as identity_name, i.external_id, ct.display_name as contact_name,
    lc.id as cycle_id, lc.status, lc.handler, lc.owner_member_id, lc.ai_paused, lc.snoozed_until,
    t.preview, t.last_direction, t.last_message_at, t.last_inbound_at,
    (select count(*) from inbox_messages m
      where m.thread_id = t.id and m.direction = 'inbound'
        and m.seq > coalesce((select r.last_read_seq from thread_read_states r
                              where r.thread_id = t.id and r.member_id = ${viewer.membershipId}), 0))::int as unread,
    exists (select 1 from outbound_messages o where o.thread_id = t.id and o.state in ('failed', 'unknown')) as has_failed
`;

export async function listThreads(
  tx: Tx,
  query: ThreadListQuery,
  viewer: Viewer,
  now: Date,
): Promise<{ data: ThreadSummary[]; nextCursor: string | null }> {
  const asLike = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  // Names are stored by `contactSearchText`, where a phone number is its digits; what people wrote is
  // stored by the database's twin of the same normaliser, where a number stays as it was typed.
  const needle = query.search ? searchQuery(query.search) : null;
  const like = needle ? asLike(needle) : null;
  const bodyLike = query.search?.trim() ? asLike(normalizeArabic(query.search.trim())) : null;
  const waiting = query.sort === "waiting_longest";
  let cursorCond = sql`true`;
  if (query.cursor) {
    const [stamp, id] = Buffer.from(query.cursor, "base64url").toString("utf8").split("|");
    if (!stamp || !id) throw new AppError("validation_failed", {}, { detail: "Reload the list to reset its cursor." });
    cursorCond = waiting
      ? sql`(t.last_inbound_at, t.id) > (${stamp}::timestamptz, ${id})`
      : sql`(coalesce(t.last_message_at, 'epoch'::timestamptz), t.id) < (${stamp}::timestamptz, ${id})`;
  }
  const result = await tx.execute(sql`
    ${SELECT(viewer)}
    ${FROM}
    where ${viewCondition(query.view, viewer)}
      ${query.channelId ? sql`and t.channel_id = ${query.channelId}` : sql``}
      ${query.channelKind ? sql`and ch.kind = ${query.channelKind}` : sql``}
      ${query.ownerMembershipId ? sql`and lc.owner_member_id = ${query.ownerMembershipId}` : sql``}
      ${query.contactId ? sql`and i.contact_id = ${query.contactId}` : sql``}
      ${
        like
          ? sql`and (ct.search_text like ${like} or i.search_text like ${like}
        or t.id in (select m.thread_id from inbox_messages m where m.search_text like ${bodyLike}))`
          : sql``
      }
      and ${cursorCond}
    order by ${waiting ? sql`t.last_inbound_at asc nulls last, t.id asc` : sql`coalesce(t.last_message_at, 'epoch'::timestamptz) desc, t.id desc`}
    limit ${query.limit + 1}
  `);
  const rows = result.rows as Row[];
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  const more = rows.length > query.limit && last !== undefined;
  const stamp = waiting ? last?.last_inbound_at : (last?.last_message_at ?? new Date(0));
  return {
    data: page.map((r) => toSummary(r, now)),
    nextCursor: more && stamp ? Buffer.from(`${new Date(stamp).toISOString()}|${last.id}`).toString("base64url") : null,
  };
}

export async function getThreadSummary(tx: Tx, threadId: string, viewer: Viewer, now: Date): Promise<ThreadSummary> {
  const result = await tx.execute(sql`${SELECT(viewer)} ${FROM} where t.id = ${threadId} and ${VISIBLE(viewer)}`);
  const row = (result.rows as Row[])[0];
  if (!row) throw new AppError("not_found");
  return toSummary(row, now);
}

/**
 * Refuses a thread the viewer may not see, as if it did not exist, so its id alone opens nothing.
 * It locks the thread first: an action that follows in the same transaction cannot act on a thread
 * that was handed to someone else in between.
 */
export async function assertThreadVisible(tx: Tx, threadId: string, viewer: Viewer): Promise<void> {
  await tx.execute(sql`select 1 from inbox_threads where id = ${threadId} for update`);
  const result = await tx.execute(sql`select 1 from inbox_threads t where t.id = ${threadId} and ${VISIBLE(viewer)}`);
  if (result.rows.length === 0) throw new AppError("not_found");
}

export async function inboxCounts(tx: Tx, viewer: Viewer): Promise<InboxCounts> {
  const me = viewer.membershipId;
  const result = await tx.execute(sql`
    select
      count(*) filter (where lc.owner_member_id = ${me} and lc.status in ('open', 'pending'))::int as mine,
      count(*) filter (where lc.handler = 'unassigned' and lc.status = 'open')::int as unassigned,
      count(*) filter (where lc.id is not null)::int as "all",
      count(*) filter (where lc.handler = 'ai')::int as ai,
      count(*) filter (where lc.status = 'snoozed' and (${viewer.seeAll} or lc.owner_member_id = ${me}))::int as snoozed,
      count(*) filter (where lc.status = 'pending' and (${viewer.seeAll} or lc.owner_member_id = ${me}))::int as pending,
      count(*) filter (where exists (select 1 from outbound_messages o where o.thread_id = t.id and o.state in ('failed', 'unknown')))::int as failed
    ${FROM}
    where ${VISIBLE(viewer)}
  `);
  const r = (result.rows[0] ?? {}) as Record<string, number>;
  return {
    mine: r["mine"] ?? 0,
    unassigned: r["unassigned"] ?? 0,
    all: r["all"] ?? 0,
    ai: r["ai"] ?? 0,
    snoozed: r["snoozed"] ?? 0,
    pending: r["pending"] ?? 0,
    failedSends: r["failed"] ?? 0,
  };
}

const toCycle = (c: typeof threadCycles.$inferSelect): CycleSummary => ({
  id: c.id as CycleSummary["id"],
  status: c.status as CycleSummary["status"],
  handler: c.handler as CycleSummary["handler"],
  ownerMembershipId: c.ownerMemberId as CycleSummary["ownerMembershipId"],
  openedAt: c.openedAt.toISOString(),
  firstResponseAt: c.firstResponseAt?.toISOString() ?? null,
  firstHumanReplyAt: c.firstHumanReplyAt?.toISOString() ?? null,
  resolvedAt: c.resolvedAt?.toISOString() ?? null,
  closingCategory: c.closingCategory as CycleSummary["closingCategory"],
  closingSummary: c.closingSummary,
});

export interface ThreadDetailRows {
  summary: ThreadSummary;
  contact: ReturnType<typeof toContact> | null;
  cycles: CycleSummary[];
  messages: InboxMessage[];
  /** Attachment id → stored file id, for the API to sign (never a URL from here). */
  attachmentFiles: Record<string, string>;
  notes: InternalNote[];
  agent: ThreadDetail["agent"];
  ticket: ThreadDetail["ticket"];
  nextBeforeSeq: number | null;
  lastSeq: number;
}

export async function getThreadDetail(
  tx: Tx,
  threadId: string,
  viewer: Viewer,
  options: { beforeSeq?: number; limit: number },
  now: Date,
): Promise<ThreadDetailRows> {
  const summary = await getThreadSummary(tx, threadId, viewer, now);
  const [contactRow] = summary.contactId
    ? await tx.select().from(contacts).where(eq(contacts.id, summary.contactId))
    : [];
  const cycles = await tx
    .select()
    .from(threadCycles)
    .where(eq(threadCycles.threadId, threadId))
    .orderBy(desc(threadCycles.openedAt))
    .limit(20);
  const rows = await tx
    .select()
    .from(inboxMessages)
    .where(
      and(
        eq(inboxMessages.threadId, threadId),
        options.beforeSeq ? lt(inboxMessages.seq, options.beforeSeq) : undefined,
      ),
    )
    .orderBy(desc(inboxMessages.seq))
    .limit(options.limit + 1);
  const page = rows.slice(0, options.limit).reverse();
  const ids = page.map((m) => m.id);
  const atts = ids.length
    ? await tx.select().from(inboxAttachments).where(inArray(inboxAttachments.messageId, ids))
    : [];
  const outs = ids.length
    ? await tx.select().from(outboundMessages).where(inArray(outboundMessages.messageId, ids))
    : [];
  const noteRows = await tx
    .select()
    .from(internalNotes)
    .where(eq(internalNotes.threadId, threadId))
    .orderBy(asc(internalNotes.createdAt), asc(internalNotes.id))
    .limit(200);
  const [agentRow] = await tx
    .select({ botId: conversations.botId, conversationId: conversations.id })
    .from(inboxThreads)
    .innerJoin(
      conversations,
      and(
        eq(conversations.id, inboxThreads.agentConversationId),
        eq(conversations.workspaceId, inboxThreads.workspaceId),
      ),
    )
    .where(eq(inboxThreads.id, threadId));
  const [ticketRow] = await tx
    .select({ id: tickets.id, number: tickets.number, status: tickets.status })
    .from(tickets)
    .where(and(eq(tickets.threadId, threadId), ne(tickets.status, "solved")));
  const [seqRow] = await tx
    .select({ last: sql<number>`coalesce(max(${inboxMessages.seq}), 0)::int` })
    .from(inboxMessages)
    .where(eq(inboxMessages.threadId, threadId));

  const attachmentFiles: Record<string, string> = {};
  const messages = page.map((m): InboxMessage => {
    const out = outs.find((o) => o.messageId === m.id);
    const attachments = atts
      .filter((a) => a.messageId === m.id)
      .map((a): InboxAttachment => {
        if (a.fileId) attachmentFiles[a.id] = a.fileId;
        return {
          id: a.id as InboxAttachment["id"],
          fileName: a.fileName,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
          status: a.status as InboxAttachment["status"],
          url: null,
        };
      });
    return {
      id: m.id as InboxMessage["id"],
      threadId: m.threadId as InboxMessage["threadId"],
      cycleId: m.cycleId as InboxMessage["cycleId"],
      seq: m.seq,
      direction: m.direction as InboxMessage["direction"],
      authorType: m.authorType as InboxMessage["authorType"],
      authorMembershipId: m.authorMemberId as InboxMessage["authorMembershipId"],
      kind: m.kind as InboxMessage["kind"],
      body: m.body,
      replyToId: m.replyToId as InboxMessage["replyToId"],
      attachments,
      delivery: out
        ? {
            id: out.id as NonNullable<InboxMessage["delivery"]>["id"],
            state: out.state as NonNullable<InboxMessage["delivery"]>["state"],
            errorCode: out.errorCode,
            errorDetail: out.errorDetail,
          }
        : null,
      createdAt: m.createdAt.toISOString(),
    };
  });
  return {
    summary,
    contact: contactRow ? toContact(contactRow) : null,
    cycles: cycles.map(toCycle),
    messages,
    attachmentFiles,
    agent: agentRow ? (agentRow as ThreadDetail["agent"]) : null,
    ticket: ticketRow ? (ticketRow as ThreadDetail["ticket"]) : null,
    notes: noteRows.map((n) => ({
      id: n.id as InternalNote["id"],
      threadId: n.threadId as InternalNote["threadId"],
      authorMembershipId: n.authorMemberId as InternalNote["authorMembershipId"],
      body: n.body,
      mentions: n.mentions as InternalNote["mentions"],
      createdAt: n.createdAt.toISOString(),
    })),
    nextBeforeSeq: rows.length > options.limit ? (page[0]?.seq ?? null) : null,
    lastSeq: seqRow?.last ?? 0,
  };
}

/** Whether a message's payload json carries media the Studio should render (kept for completeness). */
export const payloadOf = (m: typeof inboxMessages.$inferSelect): Record<string, Json> =>
  m.payload as Record<string, Json>;

/** The stored object behind an attachment, for the API to sign a short-lived link. */
export async function attachmentFileKey(
  tx: Tx,
  attachmentId: string,
): Promise<{ key: string; name: string | null; threadId: string } | null> {
  const [row] = await tx
    .select({ key: files.key, name: inboxAttachments.fileName, threadId: inboxMessages.threadId })
    .from(inboxAttachments)
    .innerJoin(inboxMessages, eq(inboxMessages.id, inboxAttachments.messageId))
    .innerJoin(files, eq(files.id, inboxAttachments.fileId))
    .where(and(eq(inboxAttachments.id, attachmentId), eq(inboxAttachments.status, "stored")));
  return row ?? null;
}
