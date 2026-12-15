/**
 * Builds the survey agent's import package:
 *
 *   pnpm tsx tools/pilot/engosoft/survey/build.ts [--hub https://…] [--out <dir>]
 *
 * Writes, into --out (default docs/pilot/engosoft/private/survey/build, git-ignored):
 * - `survey.agent.json`: a `wakeel.agent` export (ADR-099 §3) to import in the Studio, or with
 *   `apps/api/src/cli/import-agent.ts`, as a draft;
 * - `context-fields.json`: the body fields the runtime must fill from the conversation (ADR-110 §3).
 *   The agent must not go live before those bindings exist.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { AgentExport, agentSecrets } from "@wakeel/contracts";
import { buildSurveySpec, SURVEY_CONTEXT_FIELDS, TOOL_NAMES } from "./spec";

const ROOT = resolve(fileURLToPath(new URL("../../../..", import.meta.url)));

function main(): void {
  const { values } = parseArgs({
    options: {
      hub: { type: "string" },
      out: { type: "string", default: join(ROOT, "docs/pilot/engosoft/private/survey/build") },
      reasoning: { type: "string", default: "low" },
    },
  });
  const spec = buildSurveySpec({
    reasoning: values.reasoning as "none" | "low" | "medium",
    ...(values.hub ? { hubUrl: values.hub } : {}),
  });
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const exported = AgentExport.parse({
    format: "wakeel.agent",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    spec,
  });
  writeFileSync(join(out, "survey.agent.json"), `${JSON.stringify(exported, null, 2)}\n`);
  writeFileSync(
    join(out, "context-fields.json"),
    `${JSON.stringify(Object.fromEntries(TOOL_NAMES.map((name) => [name, SURVEY_CONTEXT_FIELDS])), null, 2)}\n`,
  );
  process.stdout.write(
    `${[
      `wrote ${join(out, "survey.agent.json")} (${spec.instructions.length} characters of instructions, model ${spec.model.id}, reasoning ${spec.model.reasoning})`,
      `secrets to set on the agent: ${agentSecrets(spec)
        .map((secret) => secret.name)
        .join(", ")} (value: "Bearer " + the hub's survey-agent token)`,
      "before going live: bind conversationId on every tool from the conversation (ADR-110 §3)",
    ].join("\n")}\n`,
  );
}

main();
