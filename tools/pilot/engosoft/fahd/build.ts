/**
 * Builds Fahd's production package from the private inputs:
 *
 *   pnpm tsx tools/pilot/engosoft/fahd/build.ts --kb kb_… [--sources <botpress export dir>] [--out <dir>]
 *
 * Reads docs/pilot/engosoft/private/fahd/instructions.md (git-ignored) and writes, into --out
 * (default docs/pilot/engosoft/private/fahd/build, also git-ignored):
 * - `fahd.agent.json`: a `wakeel.agent` export (ADR-099 §3) to import in the Studio or PUT as the draft;
 * - `fahd-eval.agent.json`: the same agent whose hand-over calls nothing, for a test agent (evals/bridge.ts);
 * - `kb/`: the six knowledge files to upload to the knowledge base `--kb`, renamed, nothing else;
 * - `context-fields.json`: the hand-over fields the runtime must fill from the conversation (ADR-110 §3).
 *
 * With no --kb the spec gets a placeholder id, for a dry run; the import drops knowledge anyway.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AgentExport, agentSecrets, newId } from "@wakeel/contracts";
import { buildFahdSpec, HAND_OVER_CONTEXT_FIELDS, KB_EXCLUDED, KB_FILES } from "./spec";

const ROOT = resolve(fileURLToPath(new URL("../../../..", import.meta.url)));
const PRIVATE = join(ROOT, "docs/pilot/engosoft/private/fahd");

function main(): void {
  const { values } = parseArgs({
    options: {
      kb: { type: "string" },
      sources: { type: "string" },
      out: { type: "string", default: join(PRIVATE, "build") },
      "actions-url": { type: "string" },
      reasoning: { type: "string", default: "low" },
    },
  });
  const instructionsPath = join(PRIVATE, "instructions.md");
  if (!existsSync(instructionsPath)) throw new Error(`Missing ${instructionsPath} (private, not in git)`);
  const reasoning = values.reasoning as "none" | "low" | "medium";
  const spec = buildFahdSpec({
    instructions: readFileSync(instructionsPath, "utf8"),
    kbId: values.kb ?? newId("kb"),
    reasoning,
    ...(values["actions-url"] ? { actionsUrl: values["actions-url"] } : {}),
  });
  const out = resolve(values.out);
  mkdirSync(join(out, "kb"), { recursive: true });
  const exported = AgentExport.parse({
    format: "wakeel.agent",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    spec,
  });
  writeFileSync(join(out, "fahd.agent.json"), `${JSON.stringify(exported, null, 2)}\n`);
  // The same agent with a hand-over that calls nothing, for the Bridge eval (evals/bridge.ts).
  const evalSpec = buildFahdSpec({
    instructions: spec.instructions,
    kbId: spec.knowledge[0]?.kbId ?? newId("kb"),
    reasoning,
    evalSink: true,
  });
  writeFileSync(
    join(out, "fahd-eval.agent.json"),
    `${JSON.stringify(AgentExport.parse({ ...exported, spec: evalSpec }), null, 2)}\n`,
  );
  writeFileSync(
    join(out, "context-fields.json"),
    `${JSON.stringify({ hand_over: HAND_OVER_CONTEXT_FIELDS }, null, 2)}\n`,
  );

  if (values.sources) {
    const files = join(resolve(values.sources), "files");
    for (const f of KB_FILES) copyFileSync(join(files, f.fileId), join(out, "kb", f.name));
  }
  const lines = [
    `wrote ${join(out, "fahd.agent.json")} (${spec.instructions.length} characters of instructions, model ${spec.model.id}, reasoning ${spec.model.reasoning})`,
    `secrets to set on the agent: ${agentSecrets(spec)
      .map((s) => s.name)
      .join(", ")}`,
    values.sources
      ? `knowledge files: ${KB_FILES.map((f) => f.name).join(", ")}`
      : "knowledge files: pass --sources to copy them",
    `left out on purpose: ${KB_EXCLUDED.map((f) => `${f.fileId} (${f.why})`).join("; ")}`,
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
}

main();
