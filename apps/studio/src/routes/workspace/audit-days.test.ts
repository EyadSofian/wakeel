import { expect, test } from "vitest";
import { auditKind, byDay, daysAgo } from "./audit-model";

test("entries are grouped by the reader's day, in the order they came", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour);
  const days = byDay([{ at: at(10, 9) }, { at: at(10, 0) }, { at: at(9, 23) }]);
  expect(days.map((d) => d.entries.length)).toEqual([2, 1]);
});

test("a day is counted by the calendar, not by hours, across a month's end", () => {
  const now = new Date(2027, 0, 1, 0, 30);
  expect(daysAgo(new Date(2027, 0, 1, 23), now)).toBe(0);
  expect(daysAgo(new Date(2026, 11, 31, 23, 59), now)).toBe(1);
  expect(daysAgo(new Date(2026, 11, 25), now)).toBe(7);
});

test("an action no filter names belongs to the workspace", () => {
  expect(auditKind("bot.published")).toBe("agents");
  expect(auditKind("api_key.created")).toBe("keys");
  expect(auditKind("something.else")).toBe("workspace");
});
