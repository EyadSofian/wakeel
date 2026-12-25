import { type Json, newId, type TicketPriority, type TicketStatus } from "@wakeel/contracts";
import { type Tx, ticketEvents, tickets } from "@wakeel/db";
import { and, eq, ne, sql } from "drizzle-orm";
import type { CycleState, OwnershipDraft } from "../cycle";
import { followConversation, type TicketState, type TicketStep, ticketSubject, ticketSummary } from "../ticket";
import { workspaceNow } from "./ids";

/**
 * The seam between a conversation and its ticket (ADR-139 §2). Every caller already holds the
 * thread's row lock, which is what keeps two changes of one conversation from crossing here.
 */

export type TicketRow = typeof tickets.$inferSelect;

export const ticketState = (row: TicketRow): TicketState => ({
  status: row.status as TicketStatus,
  assigneeId: row.assigneeMemberId,
});

export async function recordTicketEvent(
  tx: Tx,
  ticketId: string,
  event: TicketStep & { actor: string | null; detail?: string | null },
): Promise<void> {
  await tx.insert(ticketEvents).values({
    id: newId("tkv"),
    workspaceId: workspaceNow,
    ticketId,
    kind: event.kind,
    actorMemberId: event.actor,
    toMemberId: event.toMemberId ?? null,
    detail: event.detail ?? null,
  });
}

/** Writes changed columns, and always the next revision, so an open editor sees it is out of date. */
export async function writeTicket(
  tx: Tx,
  id: string,
  set: Partial<typeof tickets.$inferInsert>,
): Promise<TicketRow | undefined> {
  const [row] = await tx
    .update(tickets)
    .set({ ...set, revision: sql`${tickets.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(tickets.id, id))
    .returning();
  return row;
}

export async function unsolvedTicketOf(tx: Tx, threadId: string): Promise<TicketRow | undefined> {
  const [row] = await tx
    .select()
    .from(tickets)
    .where(and(eq(tickets.threadId, threadId), ne(tickets.status, "solved")))
    .for("update");
  return row;
}

export interface NewTicket {
  subject: string;
  summary: string | null;
  priority: TicketPriority;
  origin: "agent" | "member";
  assigneeId: string | null;
  threadId: string | null;
  contactId: string | null;
  botId: string | null;
  createdBy: string | null;
}

export async function insertTicket(tx: Tx, input: NewTicket): Promise<TicketRow> {
  // Numbers have no gaps to explain and never repeat: one workspace takes them one at a time.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('tickets:' || ${workspaceNow}, 0))`);
  const [row] = await tx
    .insert(tickets)
    .values({
      id: newId("tkt"),
      workspaceId: workspaceNow,
      number: sql`(select coalesce(max(t.number), 0) + 1 from tickets t)`,
      subject: input.subject,
      summary: input.summary,
      priority: input.priority,
      origin: input.origin,
      assigneeMemberId: input.assigneeId,
      threadId: input.threadId,
      contactId: input.contactId,
      botId: input.botId,
      createdBy: input.createdBy,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

/** The agent handed a conversation over: opens its ticket, or adds to the one already open. */
export async function ticketFromHandoff(
  tx: Tx,
  input: {
    threadId: string;
    contactId: string | null;
    botId: string | null;
    reason: string;
    summary: string;
    lastWords: string | null;
    channelName: string;
  },
): Promise<TicketRow> {
  const reason = input.reason.trim().slice(0, 2_000) || null;
  const current = await unsolvedTicketOf(tx, input.threadId);
  if (current) {
    await recordTicketEvent(tx, current.id, { kind: "handed_over", actor: null, detail: reason });
    // The conversation waits for anybody again, and so does its ticket.
    const summary = ticketSummary(input.summary);
    const row = await writeTicket(tx, current.id, {
      status: "open",
      assigneeMemberId: null,
      ...(summary ? { summary } : {}),
    });
    return row ?? current;
  }
  const row = await insertTicket(tx, {
    subject: ticketSubject([input.reason, input.summary, input.lastWords], input.channelName),
    summary: ticketSummary(input.summary),
    priority: "normal",
    origin: "agent",
    assigneeId: null,
    threadId: input.threadId,
    contactId: input.contactId,
    botId: input.botId,
    createdBy: null,
  });
  await recordTicketEvent(tx, row.id, { kind: "opened", actor: null, detail: reason });
  return row;
}

/** Carries a change of the conversation over to its unsolved ticket, if it has one. */
export async function ticketFollows(
  tx: Tx,
  threadId: string,
  cycle: CycleState,
  change: OwnershipDraft | null,
  by: { actor: string | null; at: Date; solution?: string | null | undefined },
): Promise<void> {
  const row = await unsolvedTicketOf(tx, threadId);
  if (!row) return;
  const { state, steps } = followConversation(ticketState(row), cycle, change);
  if (steps.length === 0) return;
  const solution = by.solution?.trim() || null;
  await writeTicket(tx, row.id, {
    status: state.status,
    assigneeMemberId: state.assigneeId,
    ...(state.status === "solved" ? { solvedAt: by.at, solvedBy: by.actor, solution } : {}),
  });
  for (const step of steps)
    await recordTicketEvent(tx, row.id, {
      ...step,
      actor: by.actor,
      ...(step.kind === "solved" ? { detail: solution } : {}),
    });
}

/** What a system line about a ticket carries, so the Studio can link to it. */
export const ticketPayload = (row: Pick<TicketRow, "id" | "number">): Record<string, Json> => ({
  ticketId: row.id,
  ticketNumber: row.number,
});
