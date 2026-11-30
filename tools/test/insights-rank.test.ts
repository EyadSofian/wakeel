import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkJsonSchema } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { BOARDS, insightsRankTool, rankRows } from "../pilot/engosoft/insights-rank";

/**
 * The ranking tool behind "who is best" questions (2026-11-30: the agent ranked 5 of 67 salespeople
 * and named the wrong one best). Names are made up.
 */

const people = [
  { displayName: "Amal", team: "Blue", paidRevenue: 8_365.0812, cleanLeads: 145, won: 19, totalCalls: 300 },
  { displayName: "Basem", team: "Green", paidRevenue: 9_447.876, cleanLeads: 152, won: 16, totalCalls: 120 },
  { displayName: "Dina", team: "Blue", paidRevenue: 7_939.36, cleanLeads: 115, won: 12, totalCalls: 410 },
  { displayName: "Fady", team: "Green", paidRevenue: null, cleanLeads: 0, won: 0 },
  ...Array.from({ length: 20 }, (_, i) => ({
    displayName: `Rep ${String(i).padStart(2, "0")}`,
    team: "Red",
    paidRevenue: 100 * i,
    cleanLeads: i,
    won: 0,
  })),
];
const salespeople = BOARDS["salespeople"] as (typeof BOARDS)[string];
const opts = (metric: string, extra: Partial<Parameters<typeof rankRows>[1]> = {}) => ({
  metric,
  order: "desc" as const,
  offset: 0,
  limit: 10,
  show: salespeople.show,
  name: salespeople.name,
  group: salespeople.group,
  ...extra,
});

describe("rankRows", () => {
  test("ranks every row, highest first, and says where the next page starts", () => {
    const page = rankRows(people, opts("paidRevenue"));
    expect(page.total).toBe(24);
    expect(page.returned).toBe(10);
    expect(page.nextOffset).toBe(10);
    expect(page.rows.slice(0, 3).map((r) => [r.rank, r.name, r.value])).toEqual([
      [1, "Basem", 9_447.88],
      [2, "Amal", 8_365.08],
      [3, "Dina", 7_939.36],
    ]);
    expect(page.rows[0]).toMatchObject({
      group: "Green",
      figures: { paidRevenue: 9_447.88, cleanLeads: 152, won: 16 },
    });
  });

  test("the next page continues the ranking from the offset, not from the start", () => {
    const second = rankRows(people, opts("paidRevenue", { offset: 10 }));
    expect(second.rows[0]?.rank).toBe(11);
    expect(second.rows.map((r) => r.name)).not.toContain("Basem");
    const last = rankRows(people, opts("paidRevenue", { offset: 20 }));
    expect(last.returned).toBe(4);
    expect(last.nextOffset).toBeNull();
  });

  test("a row without a value comes last and is counted, never ranked first", () => {
    const asc = rankRows(people, opts("paidRevenue", { order: "asc", limit: 25 }));
    expect(asc.rows[0]?.name).toBe("Rep 00");
    expect(asc.rows.at(-1)).toMatchObject({ name: "Fady", value: null });
    expect(asc.withoutValue).toBe(1);
  });

  test("ties keep name order, so two runs agree", () => {
    const page = rankRows(people, opts("won", { limit: 25 }));
    const zeroes = page.rows.filter((r) => r.value === 0).map((r) => r.name);
    expect(zeroes).toEqual([...zeroes].sort((a, b) => a.localeCompare(b)));
  });

  test("an ad that did not deliver in the period is left out when the board requires spend", () => {
    const ads = [
      { ad: "A", spend: 820.34, crmLeads: 74, won: 7 },
      { ad: "B", spend: 0, crmLeads: 3, won: 1 },
      { ad: "C", spend: null, crmLeads: 0, won: 0 },
      { ad: "D", spend: 40, crmLeads: 1, won: 0 },
    ];
    const page = rankRows(ads, {
      ...opts("won"),
      name: ["ad"],
      show: ["spend"],
      group: undefined,
      requirePositive: "spend",
    });
    expect(page.rows.map((r) => r.name)).toEqual(["A", "D"]);
    expect(page.total).toBe(2);
  });

  test("a page is never larger than 25 rows", () => {
    expect(rankRows(people, opts("paidRevenue", { limit: 500 })).returned).toBe(24);
    expect(rankRows(people, opts("paidRevenue", { limit: 500 })).rows.length).toBeLessThanOrEqual(25);
  });
});

describe("the insightsRank tool", () => {
  const tool = insightsRankTool();

  test("its input schema is in the platform's JSON Schema subset", () => {
    expect(checkJsonSchema(tool.input)).toEqual([]);
  });

  test("every board's metrics are named on the metric field the model reads", () => {
    const metric = (tool.input as { properties: { metric: { description: string } } }).properties.metric.description;
    for (const [id, board] of Object.entries(BOARDS)) {
      expect(metric).toContain(`${id}:`);
      for (const m of Object.keys(board.metrics)) expect(metric).toContain(m);
    }
  });

  test("its description fits the platform's 1,000-character limit", () => {
    expect(tool.description.length).toBeLessThanOrEqual(1_000);
  });

  test("the sandbox source carries rankRows and is valid JavaScript", () => {
    expect(tool.source).toContain("const rankRows = ");
    // Syntax only: node --check parses the file and runs nothing.
    const dir = mkdtempSync(join(tmpdir(), "rank-"));
    const file = join(dir, "tool.mjs");
    writeFileSync(file, `export async function tool(input, env, event, ctx) {\n${tool.source}\n}\n`);
    expect(() => execFileSync(process.execPath, ["--check", file])).not.toThrow();
  });

  test("it is read-only and its timeout covers a retry and paging", () => {
    expect(tool.sideEffects).toBe(false);
    expect(tool.timeoutMs).toBeGreaterThanOrEqual(30_000);
    expect(tool.timeoutMs).toBeLessThanOrEqual(60_000);
  });
});
