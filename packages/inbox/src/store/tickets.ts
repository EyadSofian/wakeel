import {
  AppError,
  type CreateTicketRequest,
  type Ticket,
  type TicketCounts,
  type TicketDetail,
  type TicketEvent,
  type TicketListQuery,
  type TicketView,
  type UpdateTicketRequest,
} from "@wakeel/contracts";
import {
  channelIdentities,
  contacts,
  inboxChannels,
  inboxThreads,
  memberships,
  type Tx,
  ticketEvents,
  tickets,
} from "@wakeel/db";
import { and, asc, desc, eq, isNull, lt, ne, or, type SQL, sql } from "drizzle-orm";
import { assignThread, claimThread, lockThread, resolveThread, setThreadPending } from "./ops";
import { assertThreadVisible, type Viewer } from "./queries";
import { insertTicket, recordTicketEvent, type TicketRow, unsolvedTicketOf, writeTicket } from "./ticket-sync";

/**
 * What a member does with tickets (ADR-139). While its conversation is open, a ticket is taken,
 * given, set waiting and solved through the conversation's own actions, and `ticket-sync` writes the
 * result back: one path, so the inbox and the tickets page cannot disagree. A ticket without an open
 * conversation is changed directly.
 */

const COLUMNS = {
  ticket: tickets,
  customerName: sql<string | null>`coalesce(${contacts.displayName}, ${channelIdentities.displayName})`,
  channelKind: inboxChannels.kind,
};

const from = (tx: Tx) =>
  tx
    .select(COLUMNS)
    .from(tickets)
    .leftJoin(inboxThreads, eq(inboxThreads.id, tickets.threadId))
    .leftJoin(channelIdentities, eq(channelIdentities.id, inboxThreads.identityId))
    .leftJoin(inboxChannels, eq(inboxChannels.id, inboxThreads.channelId))
    .leftJoin(contacts, eq(contacts.id, sql`coalesce(${tickets.contactId}, ${channelIdentities.contactId})`));

const toTicket = (r: { ticket: TicketRow; customerName: string | null; channelKind: string | null }): Ticket => ({
  id: r.ticket.id as Ticket["id"],
  revision: r.ticket.revision,
  number: r.ticket.number,
  subject: r.ticket.subject,
  summary: r.ticket.summary,
  status: r.ticket.status as Ticket["status"],
  priority: r.ticket.priority as Ticket["priority"],
  origin: r.ticket.origin as Ticket["origin"],
  assigneeMembershipId: r.ticket.assigneeMemberId as Ticket["assigneeMembershipId"],
  threadId: r.ticket.threadId as Ticket["threadId"],
  contactId: r.ticket.contactId as Ticket["contactId"],
  botId: r.ticket.botId as Ticket["botId"],
  customerName: r.customerName,
  channelKind: r.channelKind as Ticket["channelKind"],
  solution: r.ticket.solution,
  createdAt: r.ticket.createdAt.toISOString(),
  updatedAt: r.ticket.updatedAt.toISOString(),
  solvedAt: r.ticket.solvedAt?.toISOString() ?? null,
});

/** The inbox's rule (ADR-113 §6): without `seeAll`, one's own and the ones nobody has. */
const visible = (v: Viewer): SQL | undefined =>
  v.seeAll ? undefined : or(isNull(tickets.assigneeMemberId), eq(tickets.assigneeMemberId, v.membershipId));

const inView = (view: TicketView, v: Viewer): SQL | undefined => {
  switch (view) {
    case "unsolved":
      return ne(tickets.status, "solved");
    case "mine":
      return and(ne(tickets.status, "solved"), eq(tickets.assigneeMemberId, v.membershipId));
    case "unassigned":
      return and(ne(tickets.status, "solved"), isNull(tickets.assigneeMemberId));
    case "waiting":
      return eq(tickets.status, "waiting");
    case "solved":
      return eq(tickets.status, "solved");
  }
};

export async function listTickets(
  tx: Tx,
  q: TicketListQuery,
  viewer: Viewer,
  /** The number of the last ticket already seen. Numbers only grow, so the newest has the highest. */
  before?: number,
): Promise<Ticket[]> {
  const rows = await from(tx)
    .where(
      and(
        inView(q.view, viewer),
        visible(viewer),
        q.contactId ? eq(tickets.contactId, q.contactId) : undefined,
        before ? lt(tickets.number, before) : undefined,
      ),
    )
    .orderBy(desc(tickets.number))
    .limit(q.limit + 1);
  return rows.map(toTicket);
}

export async function ticketCounts(tx: Tx, viewer: Viewer): Promise<TicketCounts> {
  const count = (view: TicketView) => sql<number>`count(*) filter (where ${inView(view, viewer)})::int`;
  const [row] = await tx
    .select({
      unsolved: count("unsolved"),
      mine: count("mine"),
      unassigned: count("unassigned"),
      waiting: count("waiting"),
    })
    .from(tickets)
    .where(visible(viewer));
  return row ?? { unsolved: 0, mine: 0, unassigned: 0, waiting: 0 };
}

export async function getTicket(tx: Tx, id: string, viewer: Viewer): Promise<TicketDetail> {
  const [row] = await from(tx).where(and(eq(tickets.id, id), visible(viewer)));
  if (!row) throw new AppError("not_found");
  const events = await tx
    .select()
    .from(ticketEvents)
    .where(eq(ticketEvents.ticketId, id))
    .orderBy(asc(ticketEvents.seq))
    .limit(200);
  return {
    ...toTicket(row),
    events: events.map((e) => ({
      id: e.id as TicketEvent["id"],
      kind: e.kind as TicketEvent["kind"],
      actorMembershipId: e.actorMemberId as TicketEvent["actorMembershipId"],
      toMembershipId: e.toMemberId as TicketEvent["toMembershipId"],
      detail: e.detail,
      at: e.at.toISOString(),
    })),
  };
}

interface Held {
  row: TicketRow;
  /** Its conversation, when that is open and with people; the ticket then moves through it. */
  threadId: string | null;
}

/** Locks the conversation before the ticket, the order every inbox action uses, so none can deadlock. */
async function hold(tx: Tx, id: string, viewer: Viewer, expected?: number): Promise<Held> {
  const [seen] = await tx
    .select({ threadId: tickets.threadId })
    .from(tickets)
    .where(and(eq(tickets.id, id), visible(viewer)));
  if (!seen) throw new AppError("not_found");
  const locked = seen.threadId ? await lockThread(tx, seen.threadId) : undefined;
  const [row] = await tx
    .select()
    .from(tickets)
    .where(and(eq(tickets.id, id), visible(viewer)))
    .for("update");
  if (!row) throw new AppError("not_found");
  if (expected !== undefined && row.revision !== expected)
    throw new AppError(
      "revision_conflict",
      {},
      { current: { rev: row.revision, doc: await getTicket(tx, id, viewer) } },
    );
  return { row, threadId: locked?.cycle ? locked.thread.id : null };
}

const mustBeUnsolved = (row: TicketRow) => {
  if (row.status === "solved") throw new AppError("ticket_solved");
};

export async function createTicket(tx: Tx, input: CreateTicketRequest, viewer: Viewer): Promise<TicketDetail> {
  let assigneeId: string | null = viewer.membershipId;
  let contactId = input.contactId ?? null;
  let botId: string | null = null;
  if (input.threadId) {
    await assertThreadVisible(tx, input.threadId, viewer);
    const locked = await lockThread(tx, input.threadId);
    if (await unsolvedTicketOf(tx, input.threadId)) throw new AppError("ticket_already_open");
    // It belongs to whoever has the conversation, and to nobody while nobody or the agent has it.
    if (locked.cycle) assigneeId = locked.cycle.ownerMemberId;
    contactId = locked.contactId;
    botId = locked.channel.botId;
  } else if (contactId) {
    const [c] = await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, contactId));
    if (!c) throw new AppError("not_found", {}, { detail: "That contact does not exist." });
  }
  const row = await insertTicket(tx, {
    subject: input.subject,
    summary: input.summary || null,
    priority: input.priority ?? "normal",
    origin: "member",
    assigneeId,
    threadId: input.threadId ?? null,
    contactId,
    botId,
    createdBy: viewer.membershipId,
  });
  await recordTicketEvent(tx, row.id, { kind: "opened", actor: viewer.membershipId });
  return getTicket(tx, row.id, { ...viewer, seeAll: true });
}

export async function updateTicket(
  tx: Tx,
  id: string,
  patch: UpdateTicketRequest,
  expected: number,
  viewer: Viewer,
): Promise<TicketDetail> {
  const { row, threadId } = await hold(tx, id, viewer, expected);
  mustBeUnsolved(row);
  const actor = viewer.membershipId;
  if (patch.status && patch.status !== row.status) {
    if (patch.status === "waiting" && threadId) await setThreadPending(tx, threadId, actor);
    else {
      await writeTicket(tx, id, { status: patch.status });
      await recordTicketEvent(tx, id, { kind: patch.status, actor });
    }
  }
  const priority = patch.priority && patch.priority !== row.priority ? patch.priority : undefined;
  if (patch.subject || priority) {
    await writeTicket(tx, id, {
      ...(patch.subject ? { subject: patch.subject } : {}),
      ...(priority ? { priority } : {}),
    });
    if (priority) await recordTicketEvent(tx, id, { kind: "priority", actor, detail: priority });
  }
  return getTicket(tx, id, viewer);
}

/** Take a ticket (`to` is oneself), give it to someone, or let go of it (`null`). */
export async function assignTicket(tx: Tx, id: string, to: string | null, viewer: Viewer): Promise<TicketDetail> {
  const me = viewer.membershipId;
  // Taking what nobody has is anyone's; everything else moves a colleague's work.
  if (to !== me && !viewer.seeAll) throw new AppError("forbidden");
  const { row, threadId } = await hold(tx, id, viewer);
  mustBeUnsolved(row);
  if (!viewer.seeAll && row.assigneeMemberId !== null && row.assigneeMemberId !== me)
    throw new AppError("ticket_already_owned");
  if (to) {
    const [m] = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.id, to));
    if (!m) throw new AppError("not_found", {}, { detail: "That member does not exist." });
  }
  if (threadId) {
    if (viewer.seeAll) await assignThread(tx, { threadId, toMembershipId: to, actorMembershipId: me });
    else await claimThread(tx, { threadId, membershipId: me });
  }
  // The conversation carries it over when its owner changed; this covers a ticket that stood apart.
  const [after] = await tx.select({ to: tickets.assigneeMemberId }).from(tickets).where(eq(tickets.id, id));
  if (after?.to !== to) {
    await writeTicket(tx, id, { assigneeMemberId: to });
    await recordTicketEvent(tx, id, { kind: "assigned", actor: me, toMemberId: to });
  }
  return getTicket(tx, id, { ...viewer, seeAll: true });
}

/**
 * Solves a ticket. Its conversation is resolved with it, so the agent answers the customer's next
 * message (ADR-139 §3). One the agent already has back keeps going; only the ticket ends.
 */
export async function solveTicket(
  tx: Tx,
  id: string,
  solution: string | undefined,
  viewer: Viewer,
  now: Date,
): Promise<TicketDetail> {
  const { row, threadId } = await hold(tx, id, viewer);
  mustBeUnsolved(row);
  const text = solution?.trim() || null;
  const locked = threadId ? await lockThread(tx, threadId) : undefined;
  if (locked?.cycle && locked.cycle.handler !== "ai") {
    await resolveThread(tx, {
      threadId: locked.thread.id,
      actor: viewer.membershipId,
      category: "support",
      ...(text ? { summary: text } : {}),
      summaryRequired: false,
      now,
    });
  } else {
    await writeTicket(tx, id, { status: "solved", solvedAt: now, solvedBy: viewer.membershipId, solution: text });
    await recordTicketEvent(tx, id, { kind: "solved", actor: viewer.membershipId, detail: text });
  }
  return getTicket(tx, id, viewer);
}

/** Opens a solved ticket again. The conversation is left as it is: writing to the customer reopens it. */
export async function reopenTicket(tx: Tx, id: string, viewer: Viewer): Promise<TicketDetail> {
  const { row } = await hold(tx, id, viewer);
  if (row.status !== "solved") throw new AppError("ticket_not_solved");
  if (row.threadId && (await unsolvedTicketOf(tx, row.threadId))) throw new AppError("ticket_already_open");
  await writeTicket(tx, id, { status: "open", solvedAt: null, solvedBy: null, solution: null });
  await recordTicketEvent(tx, id, { kind: "reopened", actor: viewer.membershipId });
  return getTicket(tx, id, viewer);
}
