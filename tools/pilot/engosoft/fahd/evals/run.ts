/**
 * Fahd's eval and timing run against the real model (it lives under `evals/`: CLAUDE.md §7).
 *
 *   PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/fahd/evals/run.ts [--case <name>] [--reasoning low] [--repeat 1]
 *
 * Reads docs/pilot/engosoft/private/fahd/{instructions.md,build/kb/*.md} (run build.ts --sources
 * first) and writes docs/pilot/engosoft/private/fahd/reports/eval-<time>.{md,json}: accuracy per case
 * and rule, p50/p95 turn time and time to first token, model calls, tokens and cost per
 * conversation from the registry prices. The hand-over is answered in memory; nothing reaches
 * chatwoot-actions or Chatwoot. Eval traffic is never billed or counted as live (CLAUDE.md §9).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { newId } from "@wakeel/contracts";
import { createLlm, platformCredentials, platformKeysFrom, type UsageEvent } from "@wakeel/llm";
import { buildFahdSpec } from "../spec";
import { CASES } from "./cases";
import { type CaseResult, percentile, runCase } from "./harness";
import { type Section, sections } from "./kb";

const ROOT = resolve(fileURLToPath(new URL("../../../../..", import.meta.url)));
const PRIVATE = join(ROOT, "docs/pilot/engosoft/private/fahd");

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      case: { type: "string" },
      reasoning: { type: "string", default: "low" },
      repeat: { type: "string", default: "1" },
    },
  });
  const key = process.env["PLATFORM_OPENAI_API_KEY"];
  if (!key) throw new Error("Set PLATFORM_OPENAI_API_KEY (a test key); evals call the real model.");

  const spec = buildFahdSpec({
    instructions: readFileSync(join(PRIVATE, "instructions.md"), "utf8"),
    kbId: newId("kb"),
    reasoning: values.reasoning as "none" | "low" | "medium",
  });
  const kbDir = join(PRIVATE, "build/kb");
  const index: Section[] = readdirSync(kbDir).flatMap((f) => sections(f, readFileSync(join(kbDir, f), "utf8")));

  let usage: UsageEvent[] = [];
  const llm = createLlm({
    credentials: platformCredentials(platformKeysFrom({ openai: key }), { workspaceKey: async () => undefined }),
    onUsage: async (e) => {
      usage.push(e);
    },
  });
  const workspaceId = newId("ws");
  const chatModel = (model: { id: string; reasoning: "auto" | "none" | "low" | "medium" | "high" }) =>
    llm.chatModel({
      model: model.id,
      reasoning: model.reasoning,
      purpose: "agent.eval",
      context: { workspaceId, mode: "eval" },
    });

  const cases = CASES.filter((c) => !values.case || c.name === values.case);
  const results: (CaseResult & { costMicroUsd: number; usage: UsageEvent[] })[] = [];
  for (let r = 0; r < Number(values.repeat); r++) {
    for (const c of cases) {
      usage = [];
      const result = await runCase(c, { spec, chatModel, sections: index, clock: () => performance.now() });
      results.push({ ...result, usage, costMicroUsd: usage.reduce((n, e) => n + e.costMicroUsd, 0) });
      process.stdout.write(`${result.failures.length === 0 ? "pass" : "FAIL"} ${c.name}\n`);
    }
  }

  const turns = results.flatMap((r) => r.turns);
  const ms = turns.map((t) => t.metrics.ms);
  const first = turns.flatMap((t) => (t.metrics.firstTokenMs === null ? [] : [t.metrics.firstTokenMs]));
  const perConv = (f: (r: (typeof results)[number]) => number) => results.map(f);
  const tokensIn = perConv((r) => r.usage.reduce((n, e) => n + e.usage.inputTokens + e.usage.cachedInputTokens, 0));
  const tokensOut = perConv((r) => r.usage.reduce((n, e) => n + e.usage.outputTokens, 0));
  const cost = perConv((r) => r.costMicroUsd);
  const passed = results.filter((r) => r.failures.length === 0).length;
  const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
  const summary = {
    at: new Date().toISOString(),
    model: spec.model.id,
    reasoning: spec.model.reasoning,
    cases: results.length,
    passed,
    accuracy: results.length === 0 ? 0 : passed / results.length,
    turnMs: { p50: percentile(ms, 50), p95: percentile(ms, 95) },
    firstTokenMs: { p50: percentile(first, 50), p95: percentile(first, 95) },
    modelCallsPerTurn: mean(turns.map((t) => t.metrics.modelCalls)),
    perConversation: {
      inputTokens: mean(tokensIn),
      outputTokens: mean(tokensOut),
      costUsd: mean(cost) / 1e6,
      costUsdP95: percentile(cost, 95) / 1e6,
    },
  };

  const lines = [
    `# Fahd eval — ${summary.at}`,
    "",
    `Model ${summary.model}, reasoning ${summary.reasoning}. ${passed}/${results.length} conversations pass (${(summary.accuracy * 100).toFixed(1)}%).`,
    "",
    "| Measure | p50 | p95 |",
    "|---|---|---|",
    `| Turn time (ms) | ${summary.turnMs.p50.toFixed(0)} | ${summary.turnMs.p95.toFixed(0)} |`,
    `| First reply token (ms) | ${summary.firstTokenMs.p50.toFixed(0)} | ${summary.firstTokenMs.p95.toFixed(0)} |`,
    "",
    `Per conversation (mean): ${summary.perConversation.inputTokens.toFixed(0)} input tokens, ${summary.perConversation.outputTokens.toFixed(0)} output tokens, $${summary.perConversation.costUsd.toFixed(5)} (p95 $${summary.perConversation.costUsdP95.toFixed(5)}). Model calls per turn: ${summary.modelCallsPerTurn.toFixed(2)}.`,
    "",
    "## Failures",
    "",
    ...results.flatMap((r) =>
      r.failures.map((f) => `- **${r.name}** turn ${f.turn}: ${f.rule} — ${f.detail.replace(/\n/g, " ")}`),
    ),
    "",
    "## Transcripts",
    "",
    ...results.flatMap((r) => [
      `### ${r.name} ${r.failures.length === 0 ? "✓" : "✗"}`,
      ...r.turns.flatMap((t) => [
        `- **user:** ${t.user}`,
        `- **fahd** (${t.metrics.ms.toFixed(0)} ms, ${t.metrics.modelCalls} calls${t.metrics.toolCalls.length ? `, ${t.metrics.toolCalls.join(", ")}` : ""}): ${t.reply.replace(/\n/g, " ⏎ ")}`,
        ...t.handOvers.map((h) => `  - hand_over: ${JSON.stringify(h)}`),
        ...(t.error ? [`  - error: ${t.error}`] : []),
      ]),
      "",
    ]),
  ];
  const dir = join(PRIVATE, "reports");
  mkdirSync(dir, { recursive: true });
  const stamp = summary.at.replace(/[:.]/g, "-");
  writeFileSync(join(dir, `eval-${stamp}.md`), `${lines.join("\n")}\n`);
  writeFileSync(join(dir, `eval-${stamp}.json`), `${JSON.stringify({ summary, results }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\nreport: ${join(dir, `eval-${stamp}.md`)}\n`);
}

await main();
