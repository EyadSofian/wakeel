import type { AutonomousNode, BotDefinition, TableOperation, Tool } from "@wakeel/contracts";
import { oneLine, schemaToTs, variableTypeToTs } from "./schema-ts";

/**
 * `tools.d.ts` (architecture §6.4 part 2): every tool on the node as a typed function on `tools`, with
 * its description as the doc comment. Only listed tools exist (CLAUDE.md §9: no implicit tools).
 */
export function toolsDts(node: AutonomousNode, definition: BotDefinition): string {
  if (node.tools.length === 0) return "declare const tools: {};";
  const members = node.tools.map((t) => member(t, definition)).join("\n\n");
  const declared = `declare const tools: {\n${members}\n};`;
  return node.tools.some((t) => t.type === "table") ? `${WHERE_TYPE}\n\n${declared}` : declared;
}

/**
 * The row filter grammar (04-contracts/table.ts `RowFilter`) as a type. `Record<string, unknown>`
 * let the model write `{ code: "861" }`, which the table refuses, and the retry cost an iteration.
 */
const WHERE_TYPE = [
  "/**",
  " * A row filter. Each column takes an object with exactly one operator, never a bare value.",
  ' * Example: { code: { eq: "861" } }, or { and: [{ kind: { eq: "course" } }, { nameEn: { contains: "PMP" } }] }.',
  " */",
  "type Where =",
  "  | { [column: string]: { eq?: unknown; ne?: unknown; gt?: unknown; gte?: unknown; lt?: unknown; lte?: unknown; in?: unknown[]; contains?: string; startsWith?: string; isNull?: boolean } }",
  "  | { and: Where[] }",
  "  | { or: Where[] }",
  "  | { not: Where };",
].join("\n");

function doc(lines: string[]): string {
  return lines.length === 1 ? `  /** ${lines[0]} */` : `  /**\n${lines.map((l) => `   * ${l}`).join("\n")}\n   */`;
}

const tableMethods: Record<TableOperation, string> = {
  find: "find(args: { where?: Where; search?: string; sort?: { column: string; direction?: 'asc' | 'desc' }[]; limit?: number }): Promise<Record<string, unknown>[]>;",
  get: "get(args: { where: Where }): Promise<Record<string, unknown> | null>;",
  insert: "insert(args: { values: Record<string, unknown> }): Promise<Record<string, unknown>>;",
  update: "update(args: { where: Where; values: Record<string, unknown> }): Promise<number>;",
  upsert: "upsert(args: { values: Record<string, unknown>; on: string }): Promise<Record<string, unknown>>;",
  delete: "delete(args: { where: Where }): Promise<number>;",
};

function member(tool: Tool, definition: BotDefinition): string {
  const description = oneLine(tool.description);
  switch (tool.type) {
    case "code": {
      const notes = [
        description,
        ...(tool.sideEffects ? ["Changes things outside the conversation; never called twice for you."] : []),
      ];
      return `${doc(notes)}\n  ${tool.name}(input: ${schemaToTs(tool.input, "  ")}): Promise<${schemaToTs(tool.output, "  ")}>;`;
    }
    case "kb_search":
      return `${doc([description, "Returns passages; cite one by writing its token, for example [[c1]]."])}\n  ${tool.name}(query: string): Promise<Array<{ token: string; title: string; section?: string; text: string }>>;`;
    case "table": {
      const ops = tool.operations.map((op) => `    ${tableMethods[op]}`).join("\n");
      return `${doc([description])}\n  ${tool.name}: {\n${ops}\n  };`;
    }
    case "workflow": {
      const wf = definition.workflows.find((w) => w.id === tool.workflowId);
      const fields = (list: typeof wf extends undefined ? never : NonNullable<typeof wf>["inputs"]) =>
        list.length === 0
          ? "Record<string, never>"
          : `{ ${list.map((f) => `${f.name}${f.required ? "" : "?"}: ${variableTypeToTs(f.type, f.schema as never)}`).join("; ")} }`;
      // ADR-035: every workflow call ends the code at the call site; the outputs come in the next step.
      const notes = [
        description,
        "Calling it ends your code at this call, and you get its outputs in your next step; call it last.",
        `Outputs: ${fields(wf?.outputs ?? [])}`,
      ];
      return `${doc(notes)}\n  ${tool.name}(input: ${fields(wf?.inputs ?? [])}): Promise<never>;`;
    }
  }
}
