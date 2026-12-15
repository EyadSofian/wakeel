import { z } from "zod";
import { KnowledgeBaseId, TableId } from "./common";
import { checkJsonSchema } from "./json-schema";

/**
 * The agent document (ADR-079 §2): everything a Studio v2 agent is, in one JSON object. The Studio
 * edits it, the graph view draws it, the runtime (`packages/agents`) compiles it into a LangGraph
 * agent, and a published version stores it unchanged. Nothing else describes an agent.
 *
 * Rules the schema enforces, so a stored spec always compiles:
 * - every tool the model can call is declared (CLAUDE.md §9: no implicit tools);
 * - tool and sub-agent names are unique, model-safe identifiers;
 * - a sub-agent only uses tools and knowledge declared on the agent;
 * - input schemas use the JSON Schema subset (`json-schema.ts`).
 */

/** What the model sees as a function name: lower snake case, starts with a letter. */
export const ToolName = z
  .string()
  .regex(/^[a-z][a-z0-9_]{1,47}$/, "Use 2–48 lower-case letters, digits and underscores, starting with a letter");
export type ToolName = z.infer<typeof ToolName>;

/** When a tool needs a person's go-ahead before it runs. */
export const ToolApproval = z.enum(["never", "always"]);
export type ToolApproval = z.infer<typeof ToolApproval>;

/** A sentence the model reads to decide when to use something. */
const Description = z.string().trim().min(10).max(1000);

/** A JSON Schema (subset) for a tool's input; must be an object schema. */
export const ToolInputSchema = z.record(z.string(), z.unknown()).superRefine((schema, ctx) => {
  for (const issue of checkJsonSchema(schema)) {
    ctx.addIssue({ code: "custom", message: issue.message, path: issue.path === "" ? [] : issue.path.split(".") });
  }
  if (schema["type"] !== "object")
    ctx.addIssue({ code: "custom", message: 'A tool input schema must have "type": "object"' });
});
export type ToolInputSchema = z.infer<typeof ToolInputSchema>;

const EMPTY_INPUT = { type: "object", properties: {} } as const;

/** An https address with a host name; `{field}` placeholders may follow in the path. */
const HTTPS_ADDRESS = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?(\/\S*)?$/i;

/** A secret stored in the workspace (Variables → Secrets), referenced by name, never by value. */
export const SecretRef = z.object({ secret: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/) });
export type SecretRef = z.infer<typeof SecretRef>;

/**
 * ADR-107 §2: the header carries the signed-in end user's credential, which the host app sends with
 * `user.credential` on the Bridge. The model never sees it; `prefix` goes before it (`Bearer `).
 */
export const EndUserCredentialRef = z.object({
  endUser: z.literal("credential"),
  prefix: z
    .string()
    .max(20)
    .regex(/^[\x21-\x7e][\x20-\x7e]*$/, "Use printable characters, for example Bearer and a space")
    .optional(),
});
export type EndUserCredentialRef = z.infer<typeof EndUserCredentialRef>;

/** A tool header's value: written text, a workspace secret, or the end user's credential. */
export const ToolHeaderValue = z.union([z.string().max(500), SecretRef, EndUserCredentialRef]);
export type ToolHeaderValue = z.infer<typeof ToolHeaderValue>;

const toolBase = {
  name: ToolName,
  description: Description,
  approval: ToolApproval.default("never"),
};

/** Reads (and optionally writes) rows of one of the bot's tables. */
export const TableToolSpec = z.object({
  ...toolBase,
  kind: z.literal("table"),
  tableId: TableId,
  access: z.enum(["read", "read_write"]).default("read"),
});

/** Calls an HTTP endpoint through the egress service. `{field}` in the path takes the input field. */
export const HttpToolSpec = z.object({
  ...toolBase,
  kind: z.literal("http"),
  method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
  url: z
    .string()
    .max(2000)
    .regex(HTTPS_ADDRESS, "Use a full https:// address, for example https://api.example.com/orders"),
  headers: z.record(z.string().regex(/^[A-Za-z0-9-]{1,64}$/), ToolHeaderValue).default({}),
  input: ToolInputSchema.default(EMPTY_INPUT),
  timeoutMs: z.number().int().min(500).max(30_000).default(10_000),
});

/** Every allowed tool of a remote MCP server (Streamable HTTP), through egress. */
export const McpToolSpec = z.object({
  ...toolBase,
  kind: z.literal("mcp"),
  url: z
    .string()
    .max(2000)
    .regex(HTTPS_ADDRESS, "Use a full https:// address, for example https://api.example.com/orders"),
  auth: SecretRef.optional(),
  /** The server's tools the agent may call; at least one, so nothing arrives implicitly. */
  allow: z.array(z.string().min(1).max(64)).min(1).max(50),
});

/**
 * JavaScript run in the sandbox as the body of an async function: `input` holds the tool's input and
 * the result is what it returns (`return { … }`). It is not a module, so `export default` does not parse.
 */
export const CodeToolSpec = z.object({
  ...toolBase,
  kind: z.literal("code"),
  source: z.string().min(1).max(50_000),
  input: ToolInputSchema.default(EMPTY_INPUT),
});

/** Hands the conversation to a person through the Bridge. */
export const HandoffToolSpec = z.object({
  ...toolBase,
  kind: z.literal("handoff"),
});

export const ToolSpec = z.discriminatedUnion("kind", [
  TableToolSpec,
  HttpToolSpec,
  McpToolSpec,
  CodeToolSpec,
  HandoffToolSpec,
]);
export type ToolSpec = z.infer<typeof ToolSpec>;
export type ToolKind = ToolSpec["kind"];

/**
 * A knowledge base the agent searches. It becomes a `search_<name>` tool; with `autoRetrieve` the
 * runtime also searches with the user's message before the first model call of a turn, which saves
 * a hop on knowledge questions (ADR-055's lesson, kept).
 */
export const KnowledgeSpec = z.object({
  kbId: KnowledgeBaseId,
  name: ToolName,
  description: Description,
  topK: z.number().int().min(1).max(20).default(6),
  autoRetrieve: z.boolean().default(false),
  /** ADR-093 §2: passages from pages with a picture may be shown as cards under the reply. */
  cards: z.boolean().default(true),
});
export type KnowledgeSpec = z.infer<typeof KnowledgeSpec>;

/** How long a reasoning model thinks; `auto` lets the runtime choose per turn. */
export const ReasoningSetting = z.enum(["auto", "none", "low", "medium", "high"]);
export type ReasoningSetting = z.infer<typeof ReasoningSetting>;

export const ModelSpec = z.object({
  /** A registry model id (`packages/llm/src/models.json`). */
  id: z.string().min(1).max(100),
  /** Tried in order when the model fails after its retries. */
  fallbacks: z.array(z.string().min(1).max(100)).max(2).default([]),
  reasoning: ReasoningSetting.default("auto"),
  /** Only for models that accept it; ignored by reasoning models. */
  temperature: z.number().min(0).max(1).optional(),
});
export type ModelSpec = z.infer<typeof ModelSpec>;

/**
 * A specialist the main agent delegates to with a task tool. It works in its own context (it does
 * not see the conversation, only the task it is given) and returns one answer.
 */
export const SubagentSpec = z.object({
  name: ToolName,
  /** When the main agent should delegate to it. */
  description: Description,
  instructions: z.string().trim().min(20).max(20_000),
  model: ModelSpec.optional(),
  /** Names of tools declared on the agent. */
  tools: z.array(ToolName).max(30).default([]),
  /** Names of knowledge entries declared on the agent. */
  knowledge: z.array(ToolName).max(10).default([]),
});
export type SubagentSpec = z.infer<typeof SubagentSpec>;

export const AgentLimits = z.object({
  /** Model calls per turn, across the main agent; sub-agents have their own budget of the same size. */
  modelCalls: z.number().int().min(1).max(30).default(12),
  toolCalls: z.number().int().min(1).max(60).default(24),
  /** Wall time for a whole turn. */
  turnSeconds: z.number().int().min(10).max(600).default(120),
});
export type AgentLimits = z.infer<typeof AgentLimits>;

/** A test case the Architect proposes and the builder keeps: a message and what a good reply does. */
export const AgentTestCase = z.object({
  input: z.string().trim().min(1).max(2000),
  expect: z.string().trim().min(5).max(1000),
});
export type AgentTestCase = z.infer<typeof AgentTestCase>;

/**
 * How the agent looks to people (ADR-083): an icon from a fixed set and one of the category
 * colours. The model never reads it; a spec without it gets the default robot.
 */
export const AGENT_ICONS = [
  "robot",
  "headset",
  "storefront",
  "graduation-cap",
  "briefcase",
  "stethoscope",
  "house-line",
  "car",
  "airplane",
  "shopping-bag",
  "chat-circle",
  "lightning",
  "buildings",
  "bank",
  "wrench",
  "heart",
] as const;
export const AGENT_COLORS = ["ai", "logic", "tool", "trigger", "human", "flow"] as const;
export const AgentAppearance = z.object({
  icon: z.enum(AGENT_ICONS).default("robot"),
  color: z.enum(AGENT_COLORS).default("ai"),
});
export type AgentAppearance = z.infer<typeof AgentAppearance>;

export const AGENT_SPEC_VERSION = 1;

/** The registry model a new agent uses when the workspace has not chosen a default. */
export const DEFAULT_AGENT_MODEL = "gpt-6.1-terra";

export const AgentSpec = z
  .object({
    specVersion: z.literal(AGENT_SPEC_VERSION),
    name: z.string().trim().min(1).max(80),
    /** One line for people browsing agents; the model does not read it. */
    summary: z.string().trim().max(300).default(""),
    appearance: AgentAppearance.optional(),
    /** The language the agent answers in; `auto` follows the user. */
    language: z.enum(["auto", "ar", "en"]).default("auto"),
    instructions: z.string().trim().min(20).max(40_000),
    /** Sent before the user writes anything, when the channel asks for a greeting. */
    greeting: z.string().trim().max(1000).default(""),
    model: ModelSpec,
    knowledge: z.array(KnowledgeSpec).max(10).default([]),
    tools: z.array(ToolSpec).max(40).default([]),
    subagents: z.array(SubagentSpec).max(8).default([]),
    limits: AgentLimits.default({ modelCalls: 12, toolCalls: 24, turnSeconds: 120 }),
    starters: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
    tests: z.array(AgentTestCase).max(50).default([]),
  })
  .superRefine((spec, ctx) => {
    const callable = new Map<string, string>();
    const claim = (name: string, what: string, path: (string | number)[]) => {
      const owner = callable.get(name);
      if (owner) ctx.addIssue({ code: "custom", path, message: `"${name}" is already the name of ${owner}` });
      else callable.set(name, what);
    };
    for (const [i, k] of spec.knowledge.entries())
      claim(searchToolName(k), `knowledge "${k.name}"`, ["knowledge", i, "name"]);
    for (const [i, t] of spec.tools.entries()) claim(t.name, `tool "${t.name}"`, ["tools", i, "name"]);
    for (const [i, s] of spec.subagents.entries()) claim(s.name, `sub-agent "${s.name}"`, ["subagents", i, "name"]);

    const toolNames = new Set(spec.tools.map((t) => t.name));
    // A sub-agent works out of sight inside one tool call; a pause for a person's approval there
    // could not be shown or resumed, so actions that need approval stay with the main agent.
    const needsApproval = new Set(approvalTools(spec));
    const kbNames = new Set(spec.knowledge.map((k) => k.name));
    const kbIds = new Set<string>();
    spec.knowledge.forEach((k, i) => {
      if (kbIds.has(k.kbId))
        ctx.addIssue({
          code: "custom",
          path: ["knowledge", i, "kbId"],
          message: "This knowledge base is already added",
        });
      kbIds.add(k.kbId);
    });
    spec.subagents.forEach((s, i) => {
      s.tools.forEach((name, j) => {
        if (!toolNames.has(name))
          ctx.addIssue({
            code: "custom",
            path: ["subagents", i, "tools", j],
            message: `No tool named "${name}" on this agent`,
          });
        else if (needsApproval.has(name))
          ctx.addIssue({
            code: "custom",
            path: ["subagents", i, "tools", j],
            message: `"${name}" needs approval, so only the main agent can use it`,
          });
      });
      s.knowledge.forEach((name, j) => {
        if (!kbNames.has(name))
          ctx.addIssue({
            code: "custom",
            path: ["subagents", i, "knowledge", j],
            message: `No knowledge named "${name}" on this agent`,
          });
      });
    });
  });
export type AgentSpec = z.infer<typeof AgentSpec>;
export type AgentSpecInput = z.input<typeof AgentSpec>;

/** The function name the model calls to search a knowledge entry. */
export function searchToolName(k: Pick<KnowledgeSpec, "name">): string {
  return k.name.startsWith("search_") ? k.name : `search_${k.name}`;
}

/** Names of tools that need a person's go-ahead before they run. */
export function approvalTools(spec: AgentSpec): string[] {
  return spec.tools.filter((t) => t.approval === "always").map((t) => t.name);
}

/** A secret an agent reads, and the tools that read it. */
export interface AgentSecret {
  name: string;
  tools: string[];
}

/**
 * The secrets a spec names (ADR-099 §2): HTTP tool headers and MCP server auth. For an agent these
 * are its declared config keys; each is secret, so its value is write-only. Sorted by name.
 */
export function agentSecrets(spec: Pick<AgentSpec, "tools">): AgentSecret[] {
  const byName = new Map<string, string[]>();
  const add = (name: string, tool: string) => {
    const tools = byName.get(name) ?? [];
    if (!tools.includes(tool)) tools.push(tool);
    byName.set(name, tools);
  };
  for (const tool of spec.tools) {
    if (tool.kind === "http")
      for (const value of Object.values(tool.headers))
        if (typeof value !== "string" && "secret" in value) add(value.secret, tool.name);
    if (tool.kind === "mcp" && tool.auth) add(tool.auth.secret, tool.name);
  }
  return [...byName.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, tools]) => ({ name, tools }));
}
