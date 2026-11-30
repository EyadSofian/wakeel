import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

/**
 * The embedded functions run in the sandbox as their `toString()` from a build under tsx. Vitest
 * compiles without tsx's name-keeping helper, so only a real tsx build shows what the sandbox gets:
 * on 2026-11-30 every insightsRank call failed with "'__name' is not defined". These tests build
 * the sources under tsx in a child process, then run them with plain node, as the sandbox would.
 */
const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "sandbox-source-"));

function builtSources(): Record<string, string> {
  const script = join(dir, "print.ts");
  writeFileSync(
    script,
    `import { MCP_RESULT_SOURCE } from ${JSON.stringify(join(root, "tools/pilot/engosoft/mcp-result.ts"))};
import { insightsRankTool, rankRows } from ${JSON.stringify(join(root, "tools/pilot/engosoft/insights-rank.ts"))};
import { sandboxSource } from ${JSON.stringify(join(root, "tools/pilot/engosoft/sandbox-source.ts"))};
import { COURSE_CARDS_SOURCE } from ${JSON.stringify(join(root, "tools/pilot/engosoft/course-cards.ts"))};
import { insightsAdsTool } from ${JSON.stringify(join(root, "tools/pilot/engosoft/insights-ads.ts"))};
import { insightsSummaryTool } from ${JSON.stringify(join(root, "tools/pilot/engosoft/insights-summary.ts"))};
console.log(JSON.stringify({ mcp: MCP_RESULT_SOURCE, rank: insightsRankTool().source, cards: COURSE_CARDS_SOURCE, ads: insightsAdsTool().source, summary: insightsSummaryTool().source, rankRows: sandboxSource("rankRows", rankRows) }));`,
  );
  const out = execFileSync(process.execPath, ["--import", "tsx", script], { cwd: root, encoding: "utf8" });
  return JSON.parse(out.trim().split("\n").at(-1) as string) as Record<string, string>;
}

/** Runs `body` with plain node and returns what it printed. */
function run(body: string): string {
  const file = join(dir, `run-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(file, body);
  return execFileSync(process.execPath, [file], { encoding: "utf8" }).trim();
}

describe("functions embedded in sandbox tools, as a tsx build produces them", () => {
  const sources = builtSources();

  test("readMcpResult runs outside the module it was written in", () => {
    const result = {
      content: [
        { type: "text", text: JSON.stringify({ rows: [1] }) },
        { type: "text", text: JSON.stringify({ media: [{ kind: "image", url: "https://x.test/a.png" }] }) },
      ],
    };
    const out = run(`${sources["mcp"]}\nconsole.log(JSON.stringify(readMcpResult(${JSON.stringify(result)})));`);
    expect(JSON.parse(out)).toEqual({ rows: [1], media: [{ kind: "image", url: "https://x.test/a.png" }] });
  });

  test("rankRows runs outside the module it was written in", () => {
    const rankRowsSource = sources["rankRows"] as string;
    expect(sources["rank"]).toContain(rankRowsSource);
    const rows = [
      { displayName: "أمل", team: "أزرق", paidRevenue: 10 },
      { displayName: "Basem", team: "Green", paidRevenue: 20 },
    ];
    const opts = {
      metric: "paidRevenue",
      order: "desc",
      offset: 0,
      limit: 10,
      show: [],
      name: ["displayName"],
      group: "team",
    };
    const out = run(
      `${rankRowsSource}\n` +
        `console.log(JSON.stringify(rankRows(${JSON.stringify(rows)}, ${JSON.stringify(opts)}).rows.map((r) => r.name)));`,
    );
    expect(JSON.parse(out)).toEqual(["Basem", "أمل"]);
  });

  test("every embedded source defines __name if it calls it", () => {
    for (const [name, source] of Object.entries(sources))
      if (source.includes("__name(")) expect(source, name).toContain("var __name = ");
  });
});
