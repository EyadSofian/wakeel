import { AgentSpec, type AgentSpecInput, searchToolName, type ToolKind, type ToolSpec } from "@wakeel/contracts";
import type { Category } from "@wakeel/ui";

/**
 * Pure helpers for the Build screen (ADR-079 §3): what the graph shows for a spec, and the edits
 * the inspector and the Add menu make. Everything returns a new spec; the store validates it.
 */

export type Selection =
  | { kind: "agent" }
  | { kind: "subagent"; name: string }
  | { kind: "tool"; name: string }
  | { kind: "knowledge"; name: string };

export const selectionId = (s: Selection): string => (s.kind === "agent" ? "agent" : `${s.kind}:${s.name}`);

export interface GraphNode {
  id: string;
  selection: Selection;
  category: Category;
  /** What kind of thing it is, for the node's small label. */
  kindLabel: string;
  title: string;
  detail: string;
  /** Needs a person's approval before it runs. */
  approval: boolean;
  x: number;
  y: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
}

/** Colour by what a node is (ADR-065 categories): the agent is AI, specialists logic, tools tool, knowledge trigger, people human. */
export const TOOL_CATEGORY: Record<ToolKind, Category> = {
  http: "tool",
  table: "tool",
  code: "tool",
  mcp: "tool",
  handoff: "human",
};

export const TOOL_LABEL: Record<ToolKind, string> = {
  http: "HTTP tool",
  table: "Table",
  code: "Code tool",
  mcp: "MCP server",
  handoff: "Hand over",
};

const COLUMN = 280;
const ROW = 112;

/** Spreads `count` items around 0, one `step` apart. */
const spread = (i: number, count: number, step: number) => (i - (count - 1) / 2) * step;

function short(text: string, max = 90): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/**
 * The agent as a graph: the main agent in the middle, its specialists below it, and each tool and
 * knowledge base on the side of whoever uses it. A tool or knowledge base the main agent and a
 * specialist both use is drawn once, with an edge from each.
 */
export function specToGraph(spec: AgentSpec): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  nodes.push({
    id: "agent",
    selection: { kind: "agent" },
    category: "ai",
    kindLabel: "Agent",
    title: spec.name,
    detail: short(spec.summary || spec.instructions),
    approval: false,
    x: 0,
    y: 0,
  });

  const knowledge = spec.knowledge.map((k, i) => ({
    id: `knowledge:${k.name}`,
    selection: { kind: "knowledge", name: k.name } as Selection,
    category: "trigger" as Category,
    kindLabel: k.autoRetrieve ? "Knowledge · searched first" : "Knowledge",
    title: k.name,
    detail: short(k.description),
    approval: false,
    x: -COLUMN * 1.4,
    y: spread(i, spec.knowledge.length, ROW),
  }));
  const tools = spec.tools.map((t, i) => ({
    id: `tool:${t.name}`,
    selection: { kind: "tool", name: t.name } as Selection,
    category: TOOL_CATEGORY[t.kind],
    kindLabel: TOOL_LABEL[t.kind],
    title: t.name,
    detail: short(t.description),
    approval: t.approval === "always",
    x: COLUMN * 1.4,
    y: spread(i, spec.tools.length, ROW),
  }));
  const subs = spec.subagents.map((s, i) => ({
    id: `subagent:${s.name}`,
    selection: { kind: "subagent", name: s.name } as Selection,
    category: "logic" as Category,
    kindLabel: "Specialist",
    title: s.name,
    detail: short(s.description),
    approval: false,
    x: spread(i, spec.subagents.length, COLUMN),
    y: Math.max(ROW * 1.8, (Math.max(spec.tools.length, spec.knowledge.length) / 2 + 0.6) * ROW),
  }));
  nodes.push(...knowledge, ...tools, ...subs);

  for (const k of knowledge) edges.push({ id: `agent->${k.id}`, from: "agent", to: k.id });
  for (const t of tools) edges.push({ id: `agent->${t.id}`, from: "agent", to: t.id });
  for (const s of spec.subagents) {
    const id = `subagent:${s.name}`;
    edges.push({ id: `agent->${id}`, from: "agent", to: id });
    for (const name of s.tools) edges.push({ id: `${id}->tool:${name}`, from: id, to: `tool:${name}` });
    for (const name of s.knowledge) edges.push({ id: `${id}->knowledge:${name}`, from: id, to: `knowledge:${name}` });
  }
  return { nodes, edges };
}

/** A name not yet used by any tool, specialist or knowledge search. */
export function freeName(spec: AgentSpecInput, base: string): string {
  const used = new Set<string>([
    ...(spec.tools ?? []).map((t) => t.name),
    ...(spec.subagents ?? []).map((s) => s.name),
    ...(spec.knowledge ?? []).flatMap((k) => [k.name, searchToolName(k)]),
  ]);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}_${i}`)) return `${base}_${i}`;
}

/** A new tool of `kind`, ready to fill in, with a description the builder replaces. */
export function newTool(spec: AgentSpecInput, kind: Exclude<ToolKind, "table" | "mcp">): ToolSpec {
  switch (kind) {
    case "http":
      return {
        kind,
        name: freeName(spec, "call_service"),
        description: "Describe when the agent should call this service and what it returns.",
        approval: "never",
        method: "GET",
        url: "https://",
        headers: {},
        input: { type: "object", properties: {} },
        timeoutMs: 10_000,
      };
    case "code":
      return {
        kind,
        name: freeName(spec, "calculate"),
        description: "Describe what this function computes and when to use it.",
        approval: "never",
        source: "// `input` holds the values the agent passes in.\nreturn { result: input };",
        input: { type: "object", properties: {} },
      };
    case "handoff":
      return {
        kind,
        name: freeName(spec, "talk_to_human"),
        description:
          "Passes the conversation to a person on the team when the user asks for one or the agent cannot help.",
        approval: "never",
      };
  }
}

export function newTableTool(spec: AgentSpecInput, table: { id: string; name: string }): ToolSpec {
  return {
    kind: "table",
    name: freeName(spec, table.name.toLowerCase().replace(/[^a-z0-9_]/g, "_") || "table"),
    description: `Looks up rows in the ${table.name} table.`,
    approval: "never",
    tableId: table.id,
    access: "read",
  };
}

export function addSubagent(spec: AgentSpec): AgentSpecInput {
  const name = freeName(spec, "specialist");
  return {
    ...spec,
    subagents: [
      ...spec.subagents,
      {
        name,
        description: "Describe the tasks the main agent should give this specialist.",
        instructions:
          "Write how this specialist works: what it checks, which knowledge it uses, and what it returns to the main agent.",
        tools: [],
        knowledge: [],
      },
    ],
  };
}

export function addKnowledge(spec: AgentSpec, kb: { id: string; name: string }): AgentSpecInput {
  const base =
    kb.name
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "") || "knowledge";
  const name = freeName(spec, /^[a-z]/.test(base) ? base.slice(0, 40) : `kb_${base}`.slice(0, 40));
  return {
    ...spec,
    knowledge: [
      ...spec.knowledge,
      {
        kbId: kb.id,
        name,
        description: `Search ${kb.name} for answers about the business before answering.`,
        topK: 6,
        autoRetrieve: spec.knowledge.length === 0,
      },
    ],
  };
}

/** Removes the selected tool, specialist or knowledge base and every reference to it. */
export function removeSelection(spec: AgentSpec, s: Selection): AgentSpecInput {
  if (s.kind === "agent") return spec;
  if (s.kind === "subagent") return { ...spec, subagents: spec.subagents.filter((x) => x.name !== s.name) };
  if (s.kind === "tool")
    return {
      ...spec,
      tools: spec.tools.filter((t) => t.name !== s.name),
      subagents: spec.subagents.map((x) => ({ ...x, tools: x.tools.filter((n) => n !== s.name) })),
    };
  return {
    ...spec,
    knowledge: spec.knowledge.filter((k) => k.name !== s.name),
    subagents: spec.subagents.map((x) => ({ ...x, knowledge: x.knowledge.filter((n) => n !== s.name) })),
  };
}

/** Renames a tool or knowledge entry and keeps the specialists that use it pointing at it. */
export function renameReference(
  spec: AgentSpecInput,
  kind: "tool" | "knowledge",
  from: string,
  to: string,
): AgentSpecInput {
  const field = kind === "tool" ? "tools" : "knowledge";
  return {
    ...spec,
    subagents: (spec.subagents ?? []).map((s) => ({
      ...s,
      [field]: (s[field] ?? []).map((n) => (n === from ? to : n)),
    })),
  };
}

/** Field problems of a candidate spec, by dotted path, or none when it is valid. */
export function specIssues(candidate: AgentSpecInput): { path: string; message: string }[] {
  const result = AgentSpec.safeParse(candidate);
  if (result.success) return [];
  return result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}
