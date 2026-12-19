import { describe, expect, it } from "vitest";
import { sortDeals, stageProbability, weightedTotals, weightedValue } from "./forecast";

const stages = [
  { id: "s1", probability: 10 },
  { id: "s2", probability: null },
  { id: "s3", probability: 60 },
  { id: "s4", probability: null },
];

describe("stage probability", () => {
  it("uses the configured chance, else the share of the way through the open stages", () => {
    expect(stageProbability(stages[0] as (typeof stages)[0], 0, 4)).toBe(10);
    expect(stageProbability(stages[1] as (typeof stages)[0], 1, 4)).toBe(40);
    expect(stageProbability(stages[3] as (typeof stages)[0], 3, 4)).toBe(80);
    expect(stageProbability({ probability: null }, 0, 0)).toBe(0);
  });
});

describe("weighted totals", () => {
  it("weights each stage and never adds currencies together", () => {
    const totals = weightedTotals(stages, [
      { stageId: "s1", currency: "EGP", amountMinor: 1_000_000 },
      { stageId: "s3", currency: "EGP", amountMinor: 500_000 },
      { stageId: "s2", currency: "SAR", amountMinor: 250_000 },
      { stageId: "gone", currency: "SAR", amountMinor: 999_999 },
    ]);
    expect(totals).toEqual([
      { currency: "EGP", amountMinor: 100_000 + 300_000 },
      { currency: "SAR", amountMinor: 100_000 },
    ]);
  });
  it("is empty without open value", () => {
    expect(weightedTotals(stages, [])).toEqual([]);
  });
});

describe("weighted value of one deal", () => {
  it("is null without a value or an open stage", () => {
    expect(weightedValue(null, "s1", stages)).toBeNull();
    expect(weightedValue({ currency: "EGP", amountMinor: 100 }, "won", stages)).toBeNull();
    expect(weightedValue({ currency: "EGP", amountMinor: 1000 }, "s3", stages)).toEqual({
      currency: "EGP",
      amountMinor: 600,
    });
  });
});

describe("sorting the table", () => {
  const deal = (title: string, over: Partial<Parameters<typeof sortDeals>[0][number]> = {}) => ({
    title,
    contactName: null,
    stageId: "s1",
    value: null,
    expectedCloseOn: null,
    createdAt: "2026-12-01T00:00:00Z",
    history: [] as { at: string }[],
    ...over,
  });
  const rows = [
    deal("ب", { value: { currency: "EGP", amountMinor: 300 }, stageId: "s3", expectedCloseOn: "2026-12-30" }),
    deal("Alpha", { value: { currency: "EGP", amountMinor: 900 }, stageId: "s1" }),
    deal("أ", { stageId: "s2", expectedCloseOn: "2026-12-20", createdAt: "2026-11-01T00:00:00Z" }),
  ];
  it("sorts by value with deals without a value last, either way", () => {
    expect(sortDeals(rows, "value", "desc", stages, "en").map((d) => d.title)).toEqual(["Alpha", "ب", "أ"]);
    expect(sortDeals(rows, "value", "asc", stages, "en").map((d) => d.title)).toEqual(["ب", "Alpha", "أ"]);
  });
  it("sorts by stage order, close date and time in stage", () => {
    expect(sortDeals(rows, "stage", "asc", stages, "en").map((d) => d.title)).toEqual(["Alpha", "أ", "ب"]);
    expect(sortDeals(rows, "close", "asc", stages, "en").map((d) => d.title)).toEqual(["أ", "ب", "Alpha"]);
    expect(sortDeals(rows, "age", "desc", stages, "en")[0]?.title).toBe("أ");
  });
  it("sorts Arabic and English titles with the locale's collation", () => {
    expect(sortDeals(rows, "title", "asc", stages, "ar").map((d) => d.title)).toEqual(["أ", "ب", "Alpha"]);
  });
  it("groups currencies in a fixed order in both directions", () => {
    const mixed = [
      deal("sar", { value: { currency: "SAR", amountMinor: 5 } }),
      deal("egp-small", { value: { currency: "EGP", amountMinor: 1 } }),
      deal("egp-big", { value: { currency: "EGP", amountMinor: 9 } }),
    ];
    expect(sortDeals(mixed, "value", "desc", stages, "en").map((d) => d.title)).toEqual([
      "egp-big",
      "egp-small",
      "sar",
    ]);
    expect(sortDeals(mixed, "value", "asc", stages, "en").map((d) => d.title)).toEqual(["egp-small", "egp-big", "sar"]);
  });
  it("weighted sorts by value times the stage's chance", () => {
    // ب: 300 × 60 % = 180; Alpha: 900 × 10 % = 90.
    expect(sortDeals(rows, "weighted", "desc", stages, "en").map((d) => d.title)).toEqual(["ب", "Alpha", "أ"]);
  });
});
