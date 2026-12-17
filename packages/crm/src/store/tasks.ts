import {
  AppError,
  type CreateTaskRequest,
  newId,
  type Task,
  type TaskListQuery,
  type TaskSummary,
  type UpdateTaskRequest,
} from "@wakeel/contracts";
import { contacts, deals, memberships, type Tx, tasks } from "@wakeel/db";
import { and, desc, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { TaskResult, TaskState } from "../task";
import * as rules from "../task";
import { workspaceNow } from "./ids";
import { checkRevision, raise } from "./issues";

/**
 * Tasks (ADR-115 §3). A member without `task.manage` sees and changes only their own tasks; one
 * they may not see is `not_found`. Reminders fire once, from the worker (see `fireDueReminders`).
 */

export interface TaskViewer {
  membershipId: string;
  /** `task.manage`: see and reassign everyone's tasks. */
  manage: boolean;
}

type Row = typeof tasks.$inferSelect;

const stateOf = (r: Row): TaskState => ({
  status: r.status as TaskState["status"],
  title: r.title,
  description: r.description,
  dueAt: r.dueAt,
  remindAt: r.remindAt,
  reminderFiredAt: r.reminderFiredAt,
  outcome: r.outcome,
});

export const toTask = (r: Row, now: Date): Task => ({
  id: r.id as Task["id"],
  revision: r.revision,
  title: r.title,
  description: r.description,
  type: r.type as Task["type"],
  priority: r.priority as Task["priority"],
  dueAt: r.dueAt?.toISOString() ?? null,
  remindAt: r.remindAt?.toISOString() ?? null,
  reminderFiredAt: r.reminderFiredAt?.toISOString() ?? null,
  assigneeMembershipId: r.assigneeMemberId as Task["assigneeMembershipId"],
  dealId: r.dealId as Task["dealId"],
  contactId: r.contactId as Task["contactId"],
  threadId: r.threadId as Task["threadId"],
  messageId: r.messageId as Task["messageId"],
  status: r.status as Task["status"],
  outcome: r.outcome,
  overdue: rules.isOverdue(stateOf(r), now),
  reminding: rules.isReminding(stateOf(r), now),
  createdAt: r.createdAt.toISOString(),
  completedAt: r.completedAt?.toISOString() ?? null,
});

const columns = (c: Partial<TaskState>): Partial<typeof tasks.$inferInsert> => ({
  ...(c.status !== undefined ? { status: c.status } : {}),
  ...(c.title !== undefined ? { title: c.title } : {}),
  ...(c.description !== undefined ? { description: c.description } : {}),
  ...(c.dueAt !== undefined ? { dueAt: c.dueAt } : {}),
  ...(c.remindAt !== undefined ? { remindAt: c.remindAt } : {}),
  ...(c.reminderFiredAt !== undefined ? { reminderFiredAt: c.reminderFiredAt } : {}),
  ...(c.outcome !== undefined ? { outcome: c.outcome } : {}),
});

const mine = (v: TaskViewer) => (v.manage ? undefined : eq(tasks.assigneeMemberId, v.membershipId));

async function lock(tx: Tx, id: string, v: TaskViewer, expected: number | undefined): Promise<Row> {
  const [row] = await tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), mine(v)))
    .for("update");
  if (!row) throw new AppError("not_found");
  if (expected !== undefined) checkRevision(row.revision, expected, toTask(row, new Date()));
  return row;
}

async function save(
  tx: Tx,
  row: Row,
  result: TaskResult,
  extra: Partial<typeof tasks.$inferInsert>,
  now: Date,
): Promise<Task> {
  if (!result.ok) raise(result);
  const [next] = await tx
    .update(tasks)
    .set({ ...columns(result.changes), ...extra, revision: sql`${tasks.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(tasks.id, row.id))
    .returning();
  if (!next) throw new AppError("not_found");
  return toTask(next, now);
}

async function checkLinks(
  tx: Tx,
  input: { dealId?: string | undefined; contactId?: string | undefined; assignee: string },
): Promise<void> {
  const [m] = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.id, input.assignee));
  if (!m) throw new AppError("not_found", {}, { detail: "That member does not exist." });
  if (input.dealId) {
    const [d] = await tx.select({ id: deals.id }).from(deals).where(eq(deals.id, input.dealId));
    if (!d) throw new AppError("not_found", {}, { detail: "That deal does not exist." });
  }
  if (input.contactId) {
    const [c] = await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.id, input.contactId));
    if (!c) throw new AppError("not_found", {}, { detail: "That contact does not exist." });
  }
}

export async function createTask(
  tx: Tx,
  input: CreateTaskRequest,
  actor: { membershipId: string | null; manage: boolean },
  now: Date,
  fallbackAssignee?: string,
): Promise<Task> {
  const assignee = (actor.manage ? input.assigneeMembershipId : undefined) ?? actor.membershipId ?? fallbackAssignee;
  if (!assignee) throw new AppError("not_found", {}, { detail: "A task needs someone to do it." });
  const details = rules.applyDetails(null, {
    title: input.title,
    description: input.description,
    dueAt: input.dueAt ? new Date(input.dueAt) : null,
    remindAt: input.remindAt ? new Date(input.remindAt) : null,
  });
  if (!details.ok) raise(details);
  await checkLinks(tx, { dealId: input.dealId, contactId: input.contactId, assignee });
  const id = newId("task");
  const c = details.changes;
  const [row] = await tx
    .insert(tasks)
    .values({
      id,
      workspaceId: workspaceNow,
      title: c.title ?? input.title,
      description: c.description ?? null,
      type: input.type,
      priority: input.priority,
      dueAt: c.dueAt ?? null,
      remindAt: c.remindAt ?? null,
      assigneeMemberId: assignee,
      dealId: input.dealId ?? null,
      contactId: input.contactId ?? null,
      threadId: input.threadId ?? null,
      messageId: input.messageId ?? null,
      createdBy: actor.membershipId,
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return toTask(row, now);
}

export async function getTask(tx: Tx, id: string, v: TaskViewer, now: Date): Promise<Task> {
  const [row] = await tx
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), mine(v)));
  if (!row) throw new AppError("not_found");
  return toTask(row, now);
}

export async function updateTask(
  tx: Tx,
  id: string,
  input: UpdateTaskRequest,
  expected: number,
  v: TaskViewer,
  now: Date,
): Promise<Task> {
  const row = await lock(tx, id, v, expected);
  const result = rules.update(stateOf(row), {
    title: input.title,
    description: input.description,
    dueAt: input.dueAt === undefined ? row.dueAt : input.dueAt ? new Date(input.dueAt) : null,
    remindAt: input.remindAt === undefined ? row.remindAt : input.remindAt ? new Date(input.remindAt) : null,
  });
  return save(tx, row, result, { type: input.type, priority: input.priority }, now);
}

export async function completeTask(
  tx: Tx,
  id: string,
  outcome: string | undefined,
  expected: number | undefined,
  v: TaskViewer,
  now: Date,
): Promise<Task> {
  const row = await lock(tx, id, v, expected);
  return save(
    tx,
    row,
    rules.complete(stateOf(row), now, outcome),
    { completedAt: now, completedBy: v.membershipId },
    now,
  );
}

export async function cancelTask(
  tx: Tx,
  id: string,
  reason: string | undefined,
  expected: number | undefined,
  v: TaskViewer,
  now: Date,
): Promise<Task> {
  const row = await lock(tx, id, v, expected);
  return save(tx, row, rules.cancel(stateOf(row), reason), { completedAt: now, completedBy: v.membershipId }, now);
}

export async function reopenTask(
  tx: Tx,
  id: string,
  expected: number | undefined,
  v: TaskViewer,
  now: Date,
): Promise<Task> {
  const row = await lock(tx, id, v, expected);
  return save(tx, row, rules.reopen(stateOf(row)), { completedAt: null, completedBy: null }, now);
}

export async function reassignTask(
  tx: Tx,
  id: string,
  assignee: string,
  expected: number,
  v: TaskViewer,
  now: Date,
): Promise<Task> {
  if (!v.manage) throw new AppError("forbidden");
  const row = await lock(tx, id, v, expected);
  const issue = rules.canReassign(stateOf(row));
  if (issue) raise({ code: issue });
  await checkLinks(tx, { assignee });
  const [next] = await tx
    .update(tasks)
    .set({ assigneeMemberId: assignee, revision: sql`${tasks.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(tasks.id, row.id))
    .returning();
  if (!next) throw new AppError("not_found");
  return toTask(next, now);
}

/** Start and end of the member's local day are the caller's: the API passes the workspace's day bounds. */
export async function listTasks(
  tx: Tx,
  q: TaskListQuery,
  v: TaskViewer,
  now: Date,
  dayEnd: Date,
  cursor?: { createdAt: Date; id: string },
): Promise<Task[]> {
  const scope =
    v.manage && q.scope !== "mine"
      ? q.scope === "team"
        ? ne(tasks.assigneeMemberId, v.membershipId)
        : undefined
      : eq(tasks.assigneeMemberId, v.membershipId);
  const statuses = q.status ? [q.status] : q.includeDone ? ["open", "done", "cancelled"] : ["open"];
  const rows = await tx
    .select()
    .from(tasks)
    .where(
      and(
        scope,
        inArray(tasks.status, statuses),
        q.dealId ? eq(tasks.dealId, q.dealId) : undefined,
        q.contactId ? eq(tasks.contactId, q.contactId) : undefined,
        q.threadId ? eq(tasks.threadId, q.threadId) : undefined,
        q.due === "overdue" ? and(eq(tasks.status, "open"), lt(tasks.dueAt, now)) : undefined,
        q.due === "today" ? and(eq(tasks.status, "open"), lt(tasks.dueAt, dayEnd)) : undefined,
        q.due === "reminding"
          ? and(
              eq(tasks.status, "open"),
              or(and(sql`${tasks.remindAt} is not null`, sql`${tasks.remindAt} <= ${now}`), lt(tasks.dueAt, now)),
            )
          : undefined,
        cursor
          ? or(
              lt(tasks.createdAt, cursor.createdAt),
              and(eq(tasks.createdAt, cursor.createdAt), lt(tasks.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(sql`${tasks.dueAt} asc nulls last`, desc(tasks.createdAt), desc(tasks.id))
    .limit(q.limit + 1);
  return rows.map((r) => toTask(r, now));
}

/** Counts for the Tasks header, all in one query over the viewer's visible tasks. */
export async function taskSummary(tx: Tx, v: TaskViewer, now: Date, dayEnd: Date): Promise<TaskSummary> {
  const day = 86_400_000;
  const [r] = await tx
    .select({
      open: sql<number>`count(*) filter (where ${tasks.status} = 'open')::int`,
      overdue: sql<number>`count(*) filter (where ${tasks.status} = 'open' and ${tasks.dueAt} < ${now})::int`,
      dueToday: sql<number>`count(*) filter (where ${tasks.status} = 'open' and ${tasks.dueAt} >= ${now} and ${tasks.dueAt} < ${dayEnd})::int`,
      reminding: sql<number>`count(*) filter (where ${tasks.status} = 'open' and ((${tasks.remindAt} is not null and ${tasks.remindAt} <= ${now}) or ${tasks.dueAt} < ${now}))::int`,
      done7: sql<number>`count(*) filter (where ${tasks.status} = 'done' and ${tasks.completedAt} >= ${new Date(now.getTime() - 7 * day)})::int`,
      done30: sql<number>`count(*) filter (where ${tasks.status} = 'done' and ${tasks.completedAt} >= ${new Date(now.getTime() - 30 * day)})::int`,
    })
    .from(tasks)
    .where(mine(v));
  return {
    open: r?.open ?? 0,
    overdue: r?.overdue ?? 0,
    dueToday: r?.dueToday ?? 0,
    reminding: r?.reminding ?? 0,
    doneLast7Days: r?.done7 ?? 0,
    doneLast30Days: r?.done30 ?? 0,
  };
}

/**
 * Marks one reminder fired and returns the task so the caller can notify the assignee, or `null`
 * if it was already fired, no longer due or no longer open (a delayed or duplicate job is a no-op).
 */
export async function fireReminder(tx: Tx, id: string, now: Date): Promise<Task | null> {
  const [row] = await tx.select().from(tasks).where(eq(tasks.id, id)).for("update");
  if (!row) return null;
  const result = rules.fireReminder(stateOf(row), now);
  if (!result.ok) return null;
  const [next] = await tx
    .update(tasks)
    .set({ ...columns(result.changes), revision: sql`${tasks.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(tasks.id, id))
    .returning();
  return next ? toTask(next, now) : null;
}
