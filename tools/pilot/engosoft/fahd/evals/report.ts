/**
 * What an eval run produced and how it is reported, shared by the local run (run.ts, the runtime in
 * process) and the Bridge run (bridge.ts, a deployed test agent), so both report the same measures
 * the same way.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { RunTokens } from "@wakeel/contracts";
import { costMicroUsd, registry } from "@wakeel/llm";
import type { Failure, TurnRecord } from "./grade";

/** One turn as measured. `null` where the run could not see it (tokens over a bare Bridge run). */
export interface TurnMetrics {
  /** From sending the message to the end of the turn. */
  ms: number;
  /** From sending the message to the first reply text. */
  firstTokenMs: number | null;
  modelCalls: number | null;
  toolCalls: string[];
  tokens: RunTokens | null;
}

export interface CaseResult {
  name: string;
  tags: string[];
  turns: (TurnRecord & { metrics: TurnMetrics; error?: string })[];
  failures: Failure[];
  /** Model spend for the whole conversation; `null` when no token counts were available. */
  costMicroUsd: number | null;
}

/** Cost of a turn's tokens at the registry's prices; `input` includes cached reads, as providers count. */
export function costOf(modelId: string, tokens: RunTokens): number {
  const cached = Math.min(tokens.cachedInput, tokens.input);
  return costMicroUsd(registry.get(modelId), {
    inputTokens: tokens.input - cached,
    cachedInputTokens: cached,
    cacheWriteTokens: 0,
    outputTokens: tokens.output,
  });
}

/** p-th percentile (nearest rank) of a list; 0 for an empty one. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? 0;
}

const mean = (xs: readonly number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);

export interface RunMeta {
  /** "local" (runtime in process, local knowledge index) or "bridge" (a deployed agent). */
  mode: "local" | "bridge";
  model: string;
  reasoning: string;
  /** False when hand-over fields could not be seen and only the department was graded. */
  fieldsGraded: boolean;
}

export function summarise(results: readonly CaseResult[], meta: RunMeta) {
  const turns = results.flatMap((r) => r.turns);
  const ms = turns.map((t) => t.metrics.ms);
  const first = turns.flatMap((t) => (t.metrics.firstTokenMs === null ? [] : [t.metrics.firstTokenMs]));
  const metered = results.filter((r) => r.costMicroUsd !== null && r.turns.every((t) => t.metrics.tokens));
  const sum = (r: CaseResult, f: (t: RunTokens) => number) =>
    r.turns.reduce((n, t) => n + (t.metrics.tokens ? f(t.metrics.tokens) : 0), 0);
  const calls = turns.flatMap((t) => (t.metrics.modelCalls === null ? [] : [t.metrics.modelCalls]));
  const cost = metered.map((r) => r.costMicroUsd ?? 0);
  const passed = results.filter((r) => r.failures.length === 0).length;
  return {
    at: new Date().toISOString(),
    ...meta,
    cases: results.length,
    passed,
    accuracy: results.length === 0 ? 0 : passed / results.length,
    turns: turns.length,
    turnMs: { p50: percentile(ms, 50), p95: percentile(ms, 95) },
    firstTokenMs: { p50: percentile(first, 50), p95: percentile(first, 95) },
    modelCallsPerTurn: calls.length === 0 ? null : mean(calls),
    perConversation:
      metered.length === 0
        ? null
        : {
            measured: metered.length,
            inputTokens: mean(metered.map((r) => sum(r, (t) => t.input))),
            cachedInputTokens: mean(metered.map((r) => sum(r, (t) => t.cachedInput))),
            outputTokens: mean(metered.map((r) => sum(r, (t) => t.output))),
            costUsd: mean(cost) / 1e6,
            costUsdP95: percentile(cost, 95) / 1e6,
          },
  };
}
export type Summary = ReturnType<typeof summarise>;

export function reportMarkdown(summary: Summary, results: readonly CaseResult[]): string {
  const per = summary.perConversation;
  const lines = [
    `# Fahd eval (${summary.mode}) — ${summary.at}`,
    "",
    `Model ${summary.model}, reasoning ${summary.reasoning}. ${summary.passed}/${summary.cases} conversations pass (${(summary.accuracy * 100).toFixed(1)}%), ${summary.turns} turns.`,
    summary.fieldsGraded
      ? ""
      : "\nHand-over fields were not visible in this run: only the department (from the closing line) was graded; course, name, complaint and summary were not.\n",
    "| Measure | p50 | p95 |",
    "|---|---|---|",
    `| Turn time (ms) | ${summary.turnMs.p50.toFixed(0)} | ${summary.turnMs.p95.toFixed(0)} |`,
    `| First reply text (ms) | ${summary.firstTokenMs.p50.toFixed(0)} | ${summary.firstTokenMs.p95.toFixed(0)} |`,
    "",
    per
      ? `Per conversation (mean of ${per.measured}): ${per.inputTokens.toFixed(0)} input tokens (${per.cachedInputTokens.toFixed(0)} cached), ${per.outputTokens.toFixed(0)} output tokens, $${per.costUsd.toFixed(5)} (p95 $${per.costUsdP95.toFixed(5)}) at registry prices.`
      : "Tokens and cost: not visible in this run.",
    summary.modelCallsPerTurn === null ? "" : `Model calls per turn: ${summary.modelCallsPerTurn.toFixed(2)}.`,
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
        `- **fahd** (${t.metrics.ms.toFixed(0)} ms${t.metrics.toolCalls.length ? `, ${t.metrics.toolCalls.join(", ")}` : ""}): ${t.reply.replace(/\n/g, " ⏎ ")}`,
        ...t.handOvers.map((h) => `  - hand_over: ${JSON.stringify(h)}`),
        ...(t.error ? [`  - error: ${t.error}`] : []),
      ]),
      "",
    ]),
  ];
  return `${lines.join("\n")}\n`;
}

/** Writes `eval-<mode>-<time>.{md,json}` into `dir`; returns the markdown path. */
export function writeReport(dir: string, summary: Summary, results: readonly CaseResult[]): string {
  mkdirSync(dir, { recursive: true });
  const stamp = `${summary.mode}-${summary.at.replace(/[:.]/g, "-")}`;
  const md = join(dir, `eval-${stamp}.md`);
  writeFileSync(md, reportMarkdown(summary, results));
  writeFileSync(join(dir, `eval-${stamp}.json`), `${JSON.stringify({ summary, results }, null, 2)}\n`);
  return md;
}
