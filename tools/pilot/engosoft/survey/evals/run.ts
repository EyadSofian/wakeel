/**
 * The survey agent's eval with the runtime in process and the real model (it lives under `evals/`:
 * CLAUDE.md §7). The hub is in memory, so nothing reaches Odoo, Chatwoot or a trainee.
 *
 *   PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/survey/evals/run.ts [--case <name>] [--reasoning low] [--repeat 1]
 *
 * Writes docs/pilot/engosoft/private/survey/reports/eval-local-<time>.json (git-ignored: replies
 * are model output) and prints the pass rate.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { newId } from "@wakeel/contracts";
import { createLlm, platformCredentials, platformKeysFrom } from "@wakeel/llm";
import { buildSurveySpec } from "../spec";
import { CASES } from "./cases";
import { type CaseRun, runCase } from "./harness";

const ROOT = resolve(fileURLToPath(new URL("../../../../..", import.meta.url)));
const REPORTS = join(ROOT, "docs/pilot/engosoft/private/survey/reports");

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      case: { type: "string" },
      reasoning: { type: "string", default: "low" },
      repeat: { type: "string", default: "1" },
    },
  });
  const key = process.env["PLATFORM_OPENAI_API_KEY"];
  if (!key) throw new Error("Set PLATFORM_OPENAI_API_KEY (a test key); this run calls the real model.");
  const spec = buildSurveySpec({ reasoning: values.reasoning as "none" | "low" | "medium" });
  const llm = createLlm({
    credentials: platformCredentials(platformKeysFrom({ openai: key }), { workspaceKey: async () => undefined }),
    // Eval traffic is never billed or counted (CLAUDE.md §9).
    onUsage: async () => undefined,
  });
  const workspaceId = newId("ws");
  const chatModel = (model: { id: string; reasoning: "auto" | "none" | "low" | "medium" | "high" }) =>
    llm.chatModel({
      model: model.id,
      reasoning: model.reasoning,
      purpose: "agent.eval",
      context: { workspaceId, mode: "eval" },
    });

  const runs: CaseRun[] = [];
  for (let r = 0; r < Number(values.repeat); r++) {
    for (const c of CASES.filter((item) => !values.case || item.name === values.case)) {
      const run = await runCase(c, { spec, chatModel, clock: () => performance.now() });
      runs.push(run);
      process.stdout.write(
        `${run.failures.length ? "FAIL" : "pass"} ${c.name}${run.failures.length ? `: ${run.failures.map((f) => f.rule).join("; ")}` : ""}\n`,
      );
    }
  }
  const passed = runs.filter((run) => !run.failures.length).length;
  const turns = runs.flatMap((run) => run.turns);
  const ms = turns.map((turn) => turn.ms).sort((a, b) => a - b);
  const summary = {
    model: spec.model.id,
    reasoning: spec.model.reasoning,
    cases: runs.length,
    passed,
    passRate: runs.length ? Math.round((passed / runs.length) * 1000) / 10 : 0,
    p50TurnMs: Math.round(ms[Math.floor(ms.length / 2)] ?? 0),
    p95TurnMs: Math.round(ms[Math.floor(ms.length * 0.95)] ?? 0),
  };
  mkdirSync(REPORTS, { recursive: true });
  const path = join(REPORTS, `eval-local-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(path, `${JSON.stringify({ summary, runs }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\nreport: ${path}\n`);
}

await main();
