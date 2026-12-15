import { describe, expect, test } from "vitest";
import { demoLeft, extendedEnd, extensionHours, formatDemoLeft, MAX_EXTEND_HOURS } from "./demo-time";

const NOW = new Date("2026-12-10T12:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms);
const HOUR = 3_600_000;

describe("how long a demo has left", () => {
  test.each([
    ["ended exactly now", 0, { ended: true }],
    ["ended an hour ago", -HOUR, { ended: true }],
    ["seconds left still reads as a minute", 5_000, { ended: false, value: 1, unit: "minute" }],
    ["under an hour in minutes", 59 * 60_000, { ended: false, value: 59, unit: "minute" }],
    ["one hour", HOUR, { ended: false, value: 1, unit: "hour" }],
    ["47 hours is not 2 days", 47 * HOUR + 59 * 60_000, { ended: false, value: 47, unit: "hour" }],
    ["two days", 48 * HOUR, { ended: false, value: 2, unit: "day" }],
    ["rounded down", 4 * 24 * HOUR - 1, { ended: false, value: 3, unit: "day" }],
  ] as const)("%s", (_, ms, expected) => {
    expect(demoLeft(later(ms), NOW)).toEqual(expected);
  });

  test("is said in the page's language", () => {
    expect(formatDemoLeft({ ended: false, value: 3, unit: "day" }, "en")).toBe("in 3 days");
    expect(formatDemoLeft({ ended: false, value: 1, unit: "hour" }, "en")).toBe("in 1 hour");
    expect(formatDemoLeft({ ended: false, value: 3, unit: "day" }, "ar")).toMatch(/أيام/);
  });
});

describe("what an extension adds", () => {
  test.each([
    ["24", "hours", 24],
    ["2", "days", 48],
    [" 14 ", "days", MAX_EXTEND_HOURS],
    ["336", "hours", MAX_EXTEND_HOURS],
  ] as const)("%s %s is %d hours", (amount, unit, hours) => {
    expect(extensionHours(amount, unit)).toBe(hours);
  });

  test.each([
    ["0", "hours"],
    ["15", "days"],
    ["337", "hours"],
    ["1.5", "days"],
    ["-2", "hours"],
    ["", "days"],
    ["two", "days"],
  ] as const)("refuses %j %s, as the api would", (amount, unit) => {
    expect(extensionHours(amount, unit)).toBeUndefined();
  });

  test("moves the end by exactly the hours added", () => {
    expect(extendedEnd(NOW, 48).toISOString()).toBe("2026-12-12T12:00:00.000Z");
  });
});
