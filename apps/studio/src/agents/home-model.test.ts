import type { AuditEntryResponse } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { changeLabel, describeActivity, sparkPaths, weekStat } from "./home-model";

describe("weekStat", () => {
  test("totals this week and compares with the week before", () => {
    const values = [1, 1, 1, 1, 1, 1, 4, 2, 2, 2, 2, 0, 0, 0];
    const s = weekStat(values);
    expect(s.total).toBe(8);
    expect(s.change).toBe(-20);
    expect(s.series).toEqual([2, 2, 2, 2, 0, 0, 0]);
    expect(changeLabel(s)).toBe("-20% from last week");
  });

  test("nothing to compare: new this week, or no traffic yet", () => {
    expect(changeLabel(weekStat([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0]))).toBe("New this week");
    expect(changeLabel(weekStat(undefined))).toBe("No live traffic yet");
    expect(weekStat(undefined).series).toHaveLength(7);
  });

  test("a rise is signed", () => {
    expect(changeLabel(weekStat([0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 3]))).toBe("+50% from last week");
  });
});

test("sparkPaths stays inside its box and closes the area", () => {
  const { line, area } = sparkPaths([0, 5, 2, 9, 0]);
  expect(line.startsWith("M0.00,30.00")).toBe(true);
  expect(area.endsWith("L100,32 L0,32 Z")).toBe(true);
  for (const n of line.match(/-?\d+\.\d+/g) ?? []) {
    expect(Number(n)).toBeGreaterThanOrEqual(0);
    expect(Number(n)).toBeLessThanOrEqual(100);
  }
  expect(sparkPaths([])).toEqual({ line: "", area: "" });
});

test("describeActivity names the agent, in words", () => {
  const entry = (action: string, meta: Record<string, string | number> = {}): AuditEntryResponse => ({
    id: "aud_1",
    at: "2026-12-10T00:00:00.000Z",
    actor: { type: "user", id: "usr_1" },
    action,
    target: { type: "bot", id: "bot_1" },
    meta,
    ip: null,
  });
  const names = { agent: (id: string) => (id === "bot_1" ? "مساعد الكورسات" : undefined) };
  expect(describeActivity(entry("bot.published", { number: 3 }), names)).toBe("published مساعد الكورسات (version 3)");
  expect(describeActivity(entry("bot.created"), names)).toBe("created مساعد الكورسات");
  expect(describeActivity(entry("config_var.set"), names)).toBe("config var set");
});
