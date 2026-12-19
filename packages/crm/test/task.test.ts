import { describe, expect, test } from "vitest";
import { type TaskState, taskRules as t } from "../src/index";

const NOW = new Date("2026-12-17T10:00:00Z");
const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000);
const task = (over: Partial<TaskState> = {}): TaskState => ({
  status: "open",
  title: "Call Mai",
  description: null,
  dueAt: at(5),
  remindAt: at(2),
  reminderFiredAt: null,
  outcome: null,
  ...over,
});

describe("applyDetails", () => {
  test("a valid task, trimmed", () => {
    expect(t.applyDetails(null, { title: "  اتصال بمي  ", description: " x ", dueAt: at(5), remindAt: at(2) })).toEqual(
      {
        ok: true,
        changes: { title: "اتصال بمي", description: "x", dueAt: at(5), remindAt: at(2), reminderFiredAt: null },
      },
    );
  });

  test.each([
    [{ title: " " }, "task_title_invalid"],
    [{ title: "x".repeat(201) }, "task_title_invalid"],
    [{ title: "x", description: "y".repeat(2001) }, "task_description_too_long"],
    [{ title: "x", dueAt: at(1), remindAt: at(2) }, "task_reminder_after_due"],
    [{ title: "x", remindAt: at(2) }, "task_reminder_needs_due"],
  ])("%j → %s", (d, code) => {
    expect(t.applyDetails(null, d)).toEqual({ ok: false, code });
  });

  test("moving the reminder re-arms it; leaving it keeps it fired", () => {
    const fired = { remindAt: at(2) };
    const same = t.applyDetails(fired, { title: "x", dueAt: at(5), remindAt: at(2) });
    expect(same.ok && "reminderFiredAt" in same.changes).toBe(false);
    const moved = t.applyDetails(fired, { title: "x", dueAt: at(5), remindAt: at(3) });
    expect(moved.ok && moved.changes.reminderFiredAt).toBeNull();
    const cleared = t.applyDetails(fired, { title: "x" });
    expect(cleared.ok && cleared.changes.remindAt).toBeNull();
  });
});

describe("overdue, reminding, firing", () => {
  test("overdue and reminding", () => {
    expect(t.isOverdue(task(), at(6))).toBe(true);
    expect(t.isOverdue(task(), at(4))).toBe(false);
    expect(t.isOverdue(task({ dueAt: null }), at(99))).toBe(false);
    expect(t.isOverdue(task({ status: "done" }), at(6))).toBe(false);
    expect(t.isReminding(task(), at(3))).toBe(true);
    expect(t.isReminding(task({ remindAt: null }), at(6))).toBe(true);
    expect(t.isReminding(task(), at(1))).toBe(false);
    expect(t.isReminding(task({ status: "cancelled" }), at(9))).toBe(false);
  });

  test("a reminder fires once, only when due, only for an open task", () => {
    expect(t.fireReminder(task(), at(1))).toEqual({ ok: false, code: "task_reminder_not_due" });
    expect(t.fireReminder(task({ remindAt: null }), at(9))).toEqual({ ok: false, code: "task_reminder_not_due" });
    expect(t.fireReminder(task({ status: "done" }), at(3))).toEqual({ ok: false, code: "task_not_open" });
    expect(t.fireReminder(task({ reminderFiredAt: at(2) }), at(3))).toEqual({
      ok: false,
      code: "task_reminder_already_fired",
    });
    expect(t.fireReminder(task(), at(3))).toEqual({ ok: true, changes: { reminderFiredAt: at(3) } });
  });
});

describe("status changes", () => {
  test("update only while open", () => {
    expect(t.update(task({ status: "done" }), { title: "x" })).toEqual({ ok: false, code: "task_not_open" });
    expect(t.update(task(), { title: "Renamed", dueAt: at(5), remindAt: at(2) })).toMatchObject({ ok: true });
  });

  test("complete, with an outcome", () => {
    expect(t.complete(task(), NOW, " Booked ")).toEqual({ ok: true, changes: { status: "done", outcome: "Booked" } });
    expect(t.complete(task({ status: "done" }), NOW)).toEqual({ ok: false, code: "task_already_done" });
    expect(t.complete(task({ status: "cancelled" }), NOW)).toEqual({ ok: false, code: "task_cancelled" });
    expect(t.complete(task(), NOW, "x".repeat(1001))).toEqual({ ok: false, code: "task_outcome_too_long" });
  });

  test("cancel, reopen and reassign", () => {
    expect(t.cancel(task(), " no longer needed ")).toEqual({
      ok: true,
      changes: { status: "cancelled", outcome: "no longer needed" },
    });
    expect(t.cancel(task(), undefined)).toEqual({ ok: true, changes: { status: "cancelled", outcome: null } });
    expect(t.cancel(task({ status: "done" }))).toEqual({ ok: false, code: "task_not_open" });
    expect(t.reopen(task({ status: "done", outcome: "x" }))).toEqual({
      ok: true,
      changes: { status: "open", outcome: null },
    });
    expect(t.reopen(task())).toEqual({ ok: false, code: "task_already_open" });
    expect(t.canReassign(task())).toBeNull();
    expect(t.canReassign(task({ status: "done" }))).toBe("task_already_done");
  });
});
