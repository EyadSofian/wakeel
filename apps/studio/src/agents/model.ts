import {
  AgentSpec,
  type AgentSpecInput,
  type AiTask,
  CRM_TOOL_ACTIONS,
  defaultApproval,
  searchToolName,
  type ToolKind,
  type ToolSpec,
} from "@wakeel/contracts/browser";
import type { Category } from "@wakeel/ui";
import type { MessageKey } from "../i18n";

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
  /** What kind of thing it is, for the node's small label: screens show `t(kindLabelKey)`. */
  kindLabelKey: MessageKey;
  title: string;
  detail: string;
  /** Needs a person's approval before it runs. */
  approval: boolean;
  /** For a specialist: the tools and knowledge it may use. */
  uses: string[];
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
  connector: "tool",
  ai_task: "ai",
  image: "tool",
  http: "tool",
  table: "tool",
  code: "tool",
  mcp: "tool",
  handoff: "human",
  crm: "tool",
};

/** What each kind of tool is called, as catalogue keys. */
export const TOOL_LABEL_KEY: Record<ToolKind, MessageKey> = {
  connector: "build.kind.connector",
  ai_task: "build.kind.aiTask",
  image: "build.kind.image",
  http: "build.kind.http",
  table: "build.kind.table",
  code: "build.kind.code",
  mcp: "build.kind.mcp",
  handoff: "build.kind.handoff",
  crm: "build.kind.crm",
};

/** Card width plus the gap between columns, the drop from the agent, and one card's height with its gap. */
const COLUMN = 320;
const DROP = 210;
const STEP = 170;

/** Spreads `count` items around 0, one `step` apart. */
const spread = (i: number, count: number, step: number) => (i - (count - 1) / 2) * step;

function short(text: string, max = 90): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}

/**
 * The agent as a tree (owner's mockup, 2026-12-11): the main agent on top and, under it, a column
 * each for its specialists, its tools and its knowledge, every card joined to the agent by an elbow
 * line. What a specialist uses is listed on its card (`uses`), not drawn as more lines. `add` is
 * where the dashed "Add component" card goes: the top of one more column at the end.
 */
export function specToGraph(spec: AgentSpec): {
  nodes: GraphNode[];
  edges: GraphEdge[];
  add: { x: number; y: number };
} {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  nodes.push({
    id: "agent",
    selection: { kind: "agent" },
    category: "ai",
    kindLabelKey: "build.kind.mainAgent",
    title: spec.name,
    detail: short(spec.summary || spec.instructions),
    approval: false,
    uses: [],
    x: 0,
    y: 0,
  });

  type Part = Omit<GraphNode, "x" | "y">;
  const columns: Part[][] = [
    spec.subagents.map((s) => ({
      id: `subagent:${s.name}`,
      selection: { kind: "subagent", name: s.name } as Selection,
      category: "logic" as Category,
      kindLabelKey: "build.kind.specialist" as MessageKey,
      title: s.name,
      detail: short(s.description),
      approval: false,
      uses: [...s.tools, ...s.knowledge],
    })),
    spec.tools.map((t) => ({
      id: `tool:${t.name}`,
      selection: { kind: "tool", name: t.name } as Selection,
      category: TOOL_CATEGORY[t.kind],
      kindLabelKey: TOOL_LABEL_KEY[t.kind],
      title: t.name,
      detail: short(t.description),
      approval: (t.approval ?? "never") !== "never",
      uses: [],
    })),
    spec.knowledge.map((k) => ({
      id: `knowledge:${k.name}`,
      selection: { kind: "knowledge", name: k.name } as Selection,
      category: "trigger" as Category,
      kindLabelKey: (k.autoRetrieve ? "build.kind.knowledgeFirst" : "build.kind.knowledge") as MessageKey,
      title: k.name,
      detail: short(k.description),
      approval: false,
      uses: [],
    })),
  ].filter((c) => c.length > 0);
  // One more column for the Add card, so the columns stay centred under the agent.
  const count = columns.length + 1;
  columns.forEach((column, c) => {
    column.forEach((n, i) => {
      nodes.push({ ...n, x: spread(c, count, COLUMN), y: DROP + i * STEP });
      edges.push({ id: `agent->${n.id}`, from: "agent", to: n.id });
    });
  });
  return { nodes, edges, add: { x: spread(columns.length, count, COLUMN), y: DROP } };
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
export function newTool(
  spec: AgentSpecInput,
  kind: Exclude<ToolKind, "table" | "mcp" | "connector" | "ai_task" | "image">,
): ToolSpec {
  switch (kind) {
    case "http":
      return {
        kind,
        name: freeName(spec, "call_service"),
        description: "Describe when the agent should call this service and what it returns.",
        approval: defaultApproval({ kind: "http", method: "GET" }),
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
    case "crm":
      return {
        kind,
        name: freeName(spec, "crm"),
        description: "Keeps the sales record of the customer in this chat: their deals, next steps, notes and tasks.",
        approval: "never",
        actions: [...CRM_TOOL_ACTIONS],
      };
  }
}

/** ADR-120 §2: an AI task card, ready for its task's settings. */
export function newAiTaskTool(spec: AgentSpecInput, task: AiTask): ToolSpec {
  const base = { kind: "ai_task" as const, approval: "never" as const, length: "short" as const };
  switch (task) {
    case "classify":
      return {
        ...base,
        task,
        name: freeName(spec, "classify_message"),
        description: "Sorts what the customer wants into one label, so the agent can route or answer the right way.",
        labels: ["Question", "Purchase", "Complaint", "Other"],
      };
    case "extract":
      return {
        ...base,
        task,
        name: freeName(spec, "extract_details"),
        description: "Takes the customer's details out of a message as fields, such as their name, phone and request.",
        fields: [
          { name: "name", type: "string", description: "The customer's name." },
          { name: "phone", type: "string", description: "The phone number." },
          { name: "request", type: "string", description: "What they asked for." },
        ],
      };
    case "translate":
      return {
        ...base,
        task,
        name: freeName(spec, "translate_text"),
        description: "Translates a text into the language the team works in before it is saved or passed on.",
        targetLanguage: "English",
      };
    case "summarize":
      return {
        ...base,
        task,
        name: freeName(spec, "summarize_text"),
        description: "Summarises a long text, such as a conversation or a document, in a few sentences.",
      };
  }
}

/** ADR-120 §2: an image card on the platform keys; a person approves each image by default. */
export function newImageTool(spec: AgentSpecInput): ToolSpec {
  return {
    kind: "image",
    name: freeName(spec, "make_image"),
    description:
      "Makes an image the customer asked for, such as a poster or a product picture, and shows it in the reply.",
    approval: "always",
    provider: "openai",
    size: "1024x1024",
  };
}

/** A new MCP server, with no tools until the builder loads the server's list and ticks some (ADR-109 §4). */
export function newMcpTool(spec: AgentSpecInput): ToolSpec {
  return {
    kind: "mcp",
    name: freeName(spec, "mcp_server"),
    description: "Describe what this server is for and when the agent should use its tools.",
    // ADR-128: a remote server may change anything, so a person approves unless the builder says not.
    approval: defaultApproval({ kind: "mcp" }),
    url: "https://",
    headers: {},
    allow: [],
    pinned: [],
    resultChars: 6_000,
    timeoutMs: 10_000,
  };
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
  return result.error.issues.map((i) => ({
    path: i.path.join("."),
    // A card with no account yet: say what to do, not what an id looks like.
    message: i.path.at(-1) === "connectionId" ? "Choose an account." : i.message,
  }));
}
