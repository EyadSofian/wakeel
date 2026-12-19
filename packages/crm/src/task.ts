/**
 * Task rules (ADR-115 §3), ported from Avenor's TaskItem. A reminder fires once per arming: moving
 * `remindAt` re-arms it, and a late or repeated delivery attempt is a no-op. Pure.
 */

export type TaskStatus = "open" | "done" | "cancelled";

export interface TaskState {
  status: TaskStatus;
  title: string;
  description: string | null;
  dueAt: Date | null;
  remindAt: Date | null;
  reminderFiredAt: Date | null;
  outcome: string | null;
}

export type TaskIssue =
  | "task_title_invalid"
  | "task_description_too_long"
  | "task_reminder_after_due"
  | "task_reminder_needs_due"
  | "task_not_open"
  | "task_already_done"
  | "task_cancelled"
  | "task_already_open"
  | "task_outcome_too_long"
  | "task_reminder_not_due"
  | "task_reminder_already_fired";

export interface TaskDetails {
  title: string;
  description?: string | null | undefined;
  dueAt?: Date | null | undefined;
  remindAt?: Date | null | undefined;
}

export type TaskResult = { ok: true; changes: Partial<TaskState> } | { ok: false; code: TaskIssue };
const refuse = (code: TaskIssue): TaskResult => ({ ok: false, code });
const clean = (s: string | null | undefined): string | null => (s?.trim() ? s.trim() : null);

/** Validates details and returns what to store; a changed reminder time re-arms it. */
export function applyDetails(current: Pick<TaskState, "remindAt"> | null, d: TaskDetails): TaskResult {
  const title = d.title.trim();
  if (title.length === 0 || title.length > 200) return refuse("task_title_invalid");
  const description = clean(d.description);
  if ((description?.length ?? 0) > 2000) return refuse("task_description_too_long");
  const due = d.dueAt ?? null;
  const remind = d.remindAt ?? null;
  if (remind && due && remind > due) return refuse("task_reminder_after_due");
  if (remind && !due) return refuse("task_reminder_needs_due");
  const rearm = current === null || remind?.getTime() !== current.remindAt?.getTime();
  return {
    ok: true,
    changes: { title, description, dueAt: due, remindAt: remind, ...(rearm ? { reminderFiredAt: null } : {}) },
  };
}

export const isOverdue = (t: Pick<TaskState, "status" | "dueAt">, now: Date): boolean =>
  t.status === "open" && t.dueAt !== null && t.dueAt < now;

/** In the reminder tray: open, and its reminder time has passed (or it is overdue). */
export const isReminding = (t: Pick<TaskState, "status" | "dueAt" | "remindAt">, now: Date): boolean =>
  t.status === "open" && ((t.remindAt !== null && t.remindAt <= now) || (t.dueAt !== null && t.dueAt < now));

export function update(t: TaskState, d: TaskDetails): TaskResult {
  if (t.status !== "open") return refuse("task_not_open");
  return applyDetails(t, d);
}

/** Delivers the reminder once. Anything but an open task whose armed reminder has passed is a no-op. */
export function fireReminder(t: TaskState, now: Date): TaskResult {
  if (t.status !== "open") return refuse("task_not_open");
  if (t.remindAt === null || t.remindAt > now) return refuse("task_reminder_not_due");
  if (t.reminderFiredAt !== null) return refuse("task_reminder_already_fired");
  return { ok: true, changes: { reminderFiredAt: now } };
}

export function complete(t: TaskState, now: Date, outcome?: string): TaskResult {
  if (t.status === "done") return refuse("task_already_done");
  if (t.status === "cancelled") return refuse("task_cancelled");
  const o = clean(outcome);
  if ((o?.length ?? 0) > 1000) return refuse("task_outcome_too_long");
  void now;
  return { ok: true, changes: { status: "done", outcome: o } };
}

export function cancel(t: TaskState, reason?: string): TaskResult {
  if (t.status !== "open") return refuse("task_not_open");
  const r = clean(reason);
  return { ok: true, changes: { status: "cancelled", outcome: r === null ? null : r.slice(0, 1000) } };
}

export function reopen(t: TaskState): TaskResult {
  if (t.status === "open") return refuse("task_already_open");
  return { ok: true, changes: { status: "open", outcome: null } };
}

export function canReassign(t: Pick<TaskState, "status">): TaskIssue | null {
  return t.status === "open" ? null : "task_already_done";
}
