import { describe, expect, it, test } from "vitest";
import {
  amountText,
  daysInStage,
  formatMoney,
  isoToLocal,
  localToIso,
  neighbourStage,
  parseAmount,
  withPendingMoves,
} from "./model";

describe("amounts", () => {
  test.each([
    ["1,250.5", "USD", 125050],
    ["12", "EGP", 1200],
    ["1250.500", "KWD", 1250500],
    ["١٢٠٫٥", "USD", null],
    ["١٢٠", "USD", 12000],
    ["12.345", "USD", null],
    ["abc", "USD", null],
    ["", "USD", null],
    ["1234567890123", "USD", null],
  ] as const)("%s in %s is %s", (text, currency, minor) => {
    expect(parseAmount(text, currency)).toBe(minor);
  });

  test("what is edited round-trips", () => {
    expect(amountText(125050, "USD")).toBe("1250.50");
    expect(amountText(1200, "EGP")).toBe("12");
    expect(parseAmount(amountText(1250500, "KWD"), "KWD")).toBe(1250500);
  });

  test("display uses the currency's digits", () => {
    expect(formatMoney(125050, "USD", "en")).toBe("$1,250.50");
    expect(formatMoney(1250500, "KWD", "en")).toContain("1,250.500");
    expect(formatMoney(100, "USD", "en")).toBe("$1");
  });
});

describe("local times", () => {
  test("a local input value round-trips through an instant", () => {
    const iso = localToIso("2026-12-17T10:30");
    expect(iso && isoToLocal(iso)).toBe("2026-12-17T10:30");
    expect(localToIso("")).toBeUndefined();
    expect(isoToLocal(null)).toBe("");
  });
});

describe("board moves", () => {
  const stages = [{ id: "a" }, { id: "b" }, { id: "c" }];
  it("finds the neighbouring stage and stops at the ends", () => {
    expect(neighbourStage(stages, "b", "next")?.id).toBe("c");
    expect(neighbourStage(stages, "b", "previous")?.id).toBe("a");
    expect(neighbourStage(stages, "c", "next")).toBeNull();
    expect(neighbourStage(stages, "a", "previous")).toBeNull();
    expect(neighbourStage(stages, "x", "next")).toBeNull();
  });
  it("counts whole days since the last stage change, else since creation", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(daysInStage({ createdAt: "2026-12-10T12:00:00Z", history: [] }, now)).toBe(7);
    expect(daysInStage({ createdAt: "2026-12-01T00:00:00Z", history: [{ at: "2026-12-16T13:00:00Z" }] }, now)).toBe(0);
    expect(daysInStage({ createdAt: "2026-12-18T00:00:00Z", history: [] }, now)).toBe(0);
  });
  it("shows pending moves and leaves the rest alone", () => {
    const deals = [
      { id: "d1", stageId: "a" },
      { id: "d2", stageId: "b" },
    ];
    expect(withPendingMoves(deals, { d1: "c" })).toEqual([
      { id: "d1", stageId: "c" },
      { id: "d2", stageId: "b" },
    ]);
    expect(withPendingMoves(deals, {})).toEqual(deals);
  });
});
