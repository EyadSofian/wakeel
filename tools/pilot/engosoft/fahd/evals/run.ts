/**
 * Fahd's eval and timing run with the runtime in process and the real model (it lives under
 * `evals/`: CLAUDE.md §7). For the deployed agent use bridge.ts; this one is for iterating on the
 * prompt where a model key is available.
 *
 *   PLATFORM_OPENAI_API_KEY=… pnpm tsx tools/pilot/engosoft/fahd/evals/run.ts [--case <name>] [--reasoning low] [--repeat 1]
 *
 * Reads docs/pilot/engosoft/private/fahd/{instructions.md,build/kb/*.md} (run build.ts --sources
 * first) and writes docs/pilot/engosoft/private/fahd/reports/eval-local-<time>.{md,json}. The
 * hand-over is answered in memory; nothing reaches chatwoot-actions or Chatwoot.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { newId } from "@wakeel/contracts";
import { createLlm, platformCredentials, platformKeysFrom } from "@wakeel/llm";
import { buildFahdSpec } from "../spec";
import { CASES } from "./cases";
import { runCase } from "./harness";
import { type Section, sections } from "./kb";
import { type CaseResult, summarise, writeReport } from "./report";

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
  if (!key) throw new Error("Set PLATFORM_OPENAI_API_KEY (a test key); this run calls the real model.");

  const spec = buildFahdSpec({
    instructions: readFileSync(join(PRIVATE, "instructions.md"), "utf8"),
    kbId: newId("kb"),
    reasoning: values.reasoning as "none" | "low" | "medium",
  });
  const kbDir = join(PRIVATE, "build/kb");
  const index: Section[] = readdirSync(kbDir).flatMap((f) => sections(f, readFileSync(join(kbDir, f), "utf8")));
  const llm = createLlm({
    credentials: platformCredentials(platformKeysFrom({ openai: key }), { workspaceKey: async () => undefined }),
    // Eval traffic is never billed or counted (CLAUDE.md §9); the report prices tokens itself.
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

  const results: CaseResult[] = [];
  for (let r = 0; r < Number(values.repeat); r++) {
    for (const c of CASES.filter((x) => !values.case || x.name === values.case)) {
      const result = await runCase(c, { spec, chatModel, sections: index, clock: () => performance.now() });
      results.push(result);
      process.stdout.write(`${result.failures.length === 0 ? "pass" : "FAIL"} ${c.name}\n`);
    }
  }
  const summary = summarise(results, {
    mode: "local",
    model: spec.model.id,
    reasoning: spec.model.reasoning,
    fieldsGraded: true,
  });
  const path = writeReport(join(PRIVATE, "reports"), summary, results);
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\nreport: ${path}\n`);
}

await main();
