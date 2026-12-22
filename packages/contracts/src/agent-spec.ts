import { z } from "zod";
import { IntegrationConnectionId, Json, KnowledgeBaseId, TableId } from "./common";
import { ConnectorAction, connectorActionWrites, isConnectorAction, parseConnectorFixed } from "./connector-actions";
import { IntegrationProvider } from "./integrations";
import { checkJsonSchema } from "./json-schema";
import { LIMITS } from "./runtime";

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
/**
 * Who agrees before a tool runs (ADR-128): `never` nobody, `confirm` the customer in the
 * conversation (a fixed card from the runtime, step 2), `always` a person on the team (the Studio
 * test chat or the Bridge; in a live channel the conversation is handed off instead, step 3).
 */
export const ToolApproval = z.enum(["never", "confirm", "always"]);
export type ToolApproval = z.infer<typeof ToolApproval>;

/** Calls `fetch`, which in the sandbox reaches other systems through egress. */
const USES_NETWORK = /\bfetch\s*\(/;

/**
 * ADR-128 §D: the approval a tool starts with when nobody chose one. A tool that can act outside
 * Wakeel (an HTTP call that is not a GET, any MCP server, code that calls `fetch`) needs a person's
 * approval, so a prompt injection cannot drive it unseen. A tool that reads, hands over, or writes
 * only the customer's own record (CRM, tables, ADR-115) does not. Connector and image tools keep the
 * `always` of ADR-120 in their own schemas. An explicit value always wins, so saved agents keep theirs.
 */
export function defaultApproval(tool: { kind: string; method?: string; source?: string }): ToolApproval {
  // ADR-128 step 2: the customer confirms outbound writes. A person approving (`always`) cannot
  // happen in a live channel, so it stays a choice the builder makes, not the default.
  switch (tool.kind) {
    case "http":
      return tool.method !== undefined && tool.method !== "GET" ? "confirm" : "never";
    case "mcp":
      return "confirm";
    case "code":
      return USES_NETWORK.test(tool.source ?? "") ? "confirm" : "never";
    default:
      return "never";
  }
}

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

/**
 * One header value of a tool that calls out (HTTP and MCP): written, a workspace secret, or the end
 * user's credential (ADR-107 §2). Both tool kinds share this type and the worker resolves it with
 * one function, so every kind of value reaches every calling tool (ADR-109 §5).
 */
export const ToolHeaderValue = z.union([z.string().max(500), SecretRef, EndUserCredentialRef]);
export type ToolHeaderValue = z.infer<typeof ToolHeaderValue>;
export const ToolHeaders = z.record(z.string().regex(/^[A-Za-z0-9-]{1,64}$/), ToolHeaderValue);
export type ToolHeaders = z.infer<typeof ToolHeaders>;

/** ADR-128 step 2: what the customer is asked before a `confirm` tool runs. Builder text, never the model's. */
export const ConfirmText = z.string().trim().min(3).max(300);

const toolBase = {
  name: ToolName,
  description: Description,
  approval: ToolApproval.default("never"),
  /** Shown to the customer above the fields and the confirm and cancel choices; a plain default otherwise. */
  confirmText: ConfirmText.optional(),
};

/** Reads (and optionally writes) rows of one of the bot's tables. */
export const TableToolSpec = z.object({
  ...toolBase,
  kind: z.literal("table"),
  tableId: TableId,
  access: z.enum(["read", "read_write"]).default("read"),
});

/** The end user's stored profile fields a bound field can read (ADR-107 §1, ADR-110 §3). */
export const END_USER_PROFILE_FIELDS = ["name", "email", "phone", "locale"] as const;

/** The longest fixed value a bound field may hold, as JSON. */
export const BOUND_VALUE_MAX_CHARS = 1_000;

/**
 * Where one bound field's value comes from (ADR-110 §3). It follows ADR-107's header value
 * (`{ "endUser": "credential" }`), so a builder learns one way to say "from this user":
 * - `{ endUser: "name" | "email" | "phone" | "locale" }`: a stored profile field;
 * - `{ endUser: "attribute", key }`: one top-level key of the user's attributes;
 * - `{ endUser: "conversation" }`: the external conversation id;
 * - `{ value }`: a fixed JSON value.
 * Strict objects, so a source can never be half one kind and half another.
 */
export const BoundFieldSource = z.union([
  z.strictObject({ endUser: z.enum([...END_USER_PROFILE_FIELDS, "conversation"]) }),
  z.strictObject({ endUser: z.literal("attribute"), key: z.string().min(1).max(64) }),
  z.strictObject({
    value: Json.refine((v) => JSON.stringify(v).length <= BOUND_VALUE_MAX_CHARS, {
      message: `Use a value of at most ${BOUND_VALUE_MAX_CHARS} characters as JSON`,
    }),
  }),
]);
export type BoundFieldSource = z.infer<typeof BoundFieldSource>;

/** A bound field's name: what a body key or a `{field}` path placeholder can be. */
const BoundFieldName = z
  .string()
  .regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "Use letters, digits and underscores, starting with a letter");

/** Calls an HTTP endpoint through the egress service. `{field}` in the path takes the input field. */
export const HttpToolSpec = z
  .object({
    ...toolBase,
    /** ADR-128: unset, it follows the method (see `defaultApproval`). */
    approval: ToolApproval.optional(),
    kind: z.literal("http"),
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]),
    url: z
      .string()
      .max(2000)
      .regex(HTTPS_ADDRESS, "Use a full https:// address, for example https://api.example.com/orders"),
    headers: ToolHeaders.default({}),
    input: ToolInputSchema.default(EMPTY_INPUT),
    /**
     * ADR-110 §3: fields filled from the conversation's end user, never from the model. They are not
     * in `input`, so the model does not see them, and they win over anything the model writes.
     */
    bind: z.record(BoundFieldName, BoundFieldSource).optional(),
    /** 10 s unless the builder lets a slow endpoint wait longer, up to 180 s (ADR-109 §1). */
    timeoutMs: z.number().int().min(500).max(LIMITS.toolTimeoutMs).default(LIMITS.fetchTimeoutMs),
  })
  .superRefine((tool, ctx) => {
    if (!tool.bind) return;
    const properties = tool.input["properties"];
    const shown = new Set(properties !== null && typeof properties === "object" ? Object.keys(properties) : []);
    const required = Array.isArray(tool.input["required"]) ? (tool.input["required"] as unknown[]) : [];
    for (const name of Object.keys(tool.bind)) {
      if (shown.has(name) || required.includes(name))
        ctx.addIssue({
          code: "custom",
          path: ["bind", name],
          message: `"${name}" is bound, so the model must not fill it; remove it from the tool's input`,
        });
    }
  })
  .transform((tool) => ({ ...tool, approval: tool.approval ?? defaultApproval(tool) }));
export type HttpToolSpec = z.infer<typeof HttpToolSpec>;

/** The names of a tool's bound fields, sorted; none for a tool without `bind`. */
export function boundFieldNames(tool: Pick<HttpToolSpec, "bind">): string[] {
  return Object.keys(tool.bind ?? {}).sort();
}

/** A name a remote MCP server gives one of its tools. */
const McpServerToolName = z.string().min(1).max(128);

/**
 * One server tool as the builder pinned it (ADR-109 §1): what the model reads about it, fixed at
 * save time so a turn never lists the server and a server change reaches the agent only through
 * Refresh and Save. `inputSchema` is normalised to the subset; `hash` is the SHA-256 (hex) of the
 * server's own `{ name, description, inputSchema }`, so Refresh can tell what changed.
 */
export const McpPinnedTool = z.object({
  name: McpServerToolName,
  title: z.string().max(200).optional(),
  description: z.string().max(2000),
  inputSchema: ToolInputSchema,
  hash: z.string().regex(/^[0-9a-f]{64}$/, "Use the SHA-256 hash in lower-case hex"),
  /**
   * How long a call to this tool may wait, when it is slower than the server's `timeoutMs` (a
   * report that takes minutes). Set by the builder per tool; the turn's time limit must cover it.
   */
  timeoutMs: z.number().int().min(500).max(LIMITS.toolTimeoutMs).optional(),
});
export type McpPinnedTool = z.infer<typeof McpPinnedTool>;

/** MCP default for the characters of one result the model reads (ADR-109 §2). */
export const MCP_RESULT_CHARS = 6_000;

/**
 * The allowed tools of a remote MCP server (Streamable HTTP), through egress (ADR-109). `allow`
 * lists every server tool the model may call, so nothing arrives implicitly; `pinned` holds what
 * the model reads about each. An allowed tool without a pin is listed once in a turn (specs from
 * before ADR-109).
 */
export const McpServerFields = z.object({
  url: z
    .string()
    .max(2000)
    .regex(HTTPS_ADDRESS, "Use a full https:// address, for example https://api.example.com/mcp"),
  headers: ToolHeaders.default({}),
  /** Sent as `Authorization: Bearer <secret>`. */
  auth: SecretRef.optional(),
  /** Per request; egress refuses longer waits. */
  timeoutMs: z.number().int().min(500).max(LIMITS.fetchTimeoutMs).default(LIMITS.fetchTimeoutMs),
});
export type McpServerFields = z.infer<typeof McpServerFields>;

export const McpToolSpec = z
  .object({
    ...toolBase,
    /** ADR-128: a remote server may change anything, so the customer confirms unless the builder says not. */
    approval: ToolApproval.default("confirm"),
    kind: z.literal("mcp"),
    ...McpServerFields.shape,
    /** The server's tools the agent may call; at least one, so nothing arrives implicitly. */
    allow: z.array(McpServerToolName).min(1).max(50),
    pinned: z.array(McpPinnedTool).max(50).default([]),
    /** Most characters of one result the model reads; the rest is cut with a hint. */
    resultChars: z.number().int().min(1_000).max(24_000).default(MCP_RESULT_CHARS),
  })
  .superRefine((tool, ctx) => {
    const allowed = new Set<string>();
    tool.allow.forEach((name, i) => {
      if (allowed.has(name))
        ctx.addIssue({ code: "custom", path: ["allow", i], message: `"${name}" is allowed twice` });
      allowed.add(name);
    });
    const pinned = new Set<string>();
    tool.pinned.forEach((p, i) => {
      if (!allowed.has(p.name))
        ctx.addIssue({
          code: "custom",
          path: ["pinned", i, "name"],
          message: `"${p.name}" is pinned but not allowed`,
        });
      else if (pinned.has(p.name))
        ctx.addIssue({ code: "custom", path: ["pinned", i, "name"], message: `"${p.name}" is pinned twice` });
      pinned.add(p.name);
    });
  });
export type McpToolSpec = z.infer<typeof McpToolSpec>;

/**
 * The function name the model calls for one server tool: the declared name, `_`, the server's
 * name, lower snake case, at most 64 characters (the providers' limit).
 */
export function mcpToolName(declared: string, serverTool: string): string {
  return `${declared}_${serverTool}`
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .slice(0, 64);
}

/**
 * JavaScript run in the sandbox as the body of an async function: `input` holds the tool's input and
 * the result is what it returns (`return { … }`). It is not a module, so `export default` does not parse.
 */
export const CodeToolSpec = z
  .object({
    ...toolBase,
    /** ADR-128: unset, it is `always` when the source calls `fetch` (see `defaultApproval`). */
    approval: ToolApproval.optional(),
    kind: z.literal("code"),
    source: z.string().min(1).max(50_000),
    input: ToolInputSchema.default(EMPTY_INPUT),
  })
  .transform((tool) => ({ ...tool, approval: tool.approval ?? defaultApproval(tool) }));

/** Hands the conversation to a person through the Bridge. */
export const HandoffToolSpec = z.object({
  ...toolBase,
  kind: z.literal("handoff"),
});

/** What an agent may do to the CRM, one tool each (ADR-115 §5). The agent never wins or loses a deal and never overrides a stage's requirements. */
export const CRM_TOOL_ACTIONS = [
  "find_deals",
  "create_deal",
  "move_stage",
  "set_next_step",
  "add_note",
  "create_task",
] as const;
export const CrmToolAction = z.enum(CRM_TOOL_ACTIONS);
export type CrmToolAction = z.infer<typeof CrmToolAction>;

/**
 * Lets the agent work the CRM for the customer it is talking to. It expands to one tool per action,
 * named `<name>_<action>`. Every action is bound to this conversation's contact: the model cannot
 * name another contact, and a deal that is not theirs is not found.
 */
export const CrmToolSpec = z.object({
  ...toolBase,
  kind: z.literal("crm"),
  actions: z
    .array(CrmToolAction)
    .min(1)
    .max(CRM_TOOL_ACTIONS.length)
    .default([...CRM_TOOL_ACTIONS]),
});

/** The name a CRM action's tool has, such as `crm_create_deal`. */
export const crmToolName = (declared: string, action: CrmToolAction): string => `${declared}_${action}`.slice(0, 64);

/** ADR-120 §2: the worker uses the pinned connection and action, outside of the model's input. */
export const ConnectorToolSpec = z
  .strictObject({
    ...toolBase,
    /** ADR-128 step 2: a write at the provider is confirmed by the customer unless the builder says not. */
    approval: ToolApproval.default("confirm"),
    kind: z.literal("connector"),
    connector: IntegrationProvider,
    action: ConnectorAction,
    connectionId: IntegrationConnectionId,
    fixed: z.record(z.string(), Json),
    input: ToolInputSchema,
  })
  .superRefine((tool, ctx) => {
    if (!isConnectorAction(tool.connector, tool.action)) {
      ctx.addIssue({ code: "custom", path: ["action"], message: "Choose an action for the selected provider." });
      return;
    }
    const fixed = parseConnectorFixed(tool.connector, tool.action, tool.fixed);
    if (!fixed.success) {
      for (const issue of fixed.error.issues) {
        ctx.addIssue({ code: "custom", path: ["fixed", ...issue.path.map(String)], message: issue.message });
      }
    }
  });
export type ConnectorToolSpec = z.infer<typeof ConnectorToolSpec>;

/** ADR-120 §2: one model call on the platform keys with a structured answer. */
export const AI_TASKS = ["extract", "classify", "translate", "summarize"] as const;
export const AiTask = z.enum(AI_TASKS);
export type AiTask = z.infer<typeof AiTask>;

const extractField = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "Use lower case, digits and underscores."),
  type: z.enum(["string", "number", "boolean"]).default("string"),
  description: z.string().trim().max(200).default(""),
});

/**
 * The text comes from the model's call; the task and its settings are the builder's. The text is
 * passed to the task model as a user message, never in its instructions (CLAUDE.md §9).
 */
export const AiTaskToolSpec = z
  .strictObject({
    ...toolBase,
    kind: z.literal("ai_task"),
    task: AiTask,
    /** classify: the labels to choose from. */
    labels: z.array(z.string().trim().min(1).max(60)).min(2).max(30).optional(),
    /** extract: the fields to fill. */
    fields: z.array(extractField).min(1).max(30).optional(),
    /** translate: the language to translate into, such as Arabic or English. */
    targetLanguage: z.string().trim().min(2).max(40).optional(),
    /** summarize: how long the summary is. */
    length: z.enum(["short", "medium", "long"]).default("short"),
    /** Extra guidance from the builder, such as a label's meaning. Never end-user text. */
    instructions: z.string().trim().max(1000).optional(),
  })
  .superRefine((tool, ctx) => {
    const need = { classify: "labels", extract: "fields", translate: "targetLanguage" } as const;
    const key = need[tool.task as keyof typeof need];
    if (key && tool[key] === undefined)
      ctx.addIssue({ code: "custom", path: [key], message: "Fill this in for the chosen task." });
  });
export type AiTaskToolSpec = z.infer<typeof AiTaskToolSpec>;

export const IMAGE_PROVIDERS = ["openai", "google"] as const;
export const IMAGE_SIZES = ["1024x1024", "1024x1536", "1536x1024"] as const;

/**
 * ADR-120 §2: generates an image on the platform keys, stores it and offers it to the reply as a
 * card. It costs money, so a person approves each image unless the builder lowers it.
 */
export const ImageToolSpec = z.strictObject({
  ...toolBase,
  approval: ToolApproval.default("always"),
  kind: z.literal("image"),
  provider: z.enum(IMAGE_PROVIDERS).default("openai"),
  size: z.enum(IMAGE_SIZES).default("1024x1024"),
  /** The look every image keeps, such as the brand's colours. Builder text, added to the prompt. */
  style: z.string().trim().max(500).optional(),
});
export type ImageToolSpec = z.infer<typeof ImageToolSpec>;

export const ToolSpec = z.discriminatedUnion("kind", [
  TableToolSpec,
  HttpToolSpec,
  McpToolSpec,
  CodeToolSpec,
  HandoffToolSpec,
  CrmToolSpec,
  ConnectorToolSpec,
  AiTaskToolSpec,
  ImageToolSpec,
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
  /** ADR-122: false shows those cards without the page's price (the date or description instead). */
  cardPrices: z.boolean().default(true),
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
  /**
   * ADR-110 §4: a registry model for a turn whose message is only small talk. It answers the
   * turn's first call with no tools, so it can greet but never state a fact or act. Never Sol: the
   * point is a faster, cheaper reply.
   */
  fast: z
    .string()
    .min(1)
    .max(100)
    .refine((id) => !/(^|[-.])sol($|[-.])/i.test(id), "Use a small, fast model for small talk, not a Sol model")
    .optional(),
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

/** ADR-130 §3: e-mails the team when a conversation starts or needs a person. The model never sees it. */
export const AgentAlerts = z
  .strictObject({
    connectionId: IntegrationConnectionId,
    to: z.array(z.email().max(200)).min(1, "Add at least one address.").max(10),
    newConversation: z.boolean().default(true),
    handoff: z.boolean().default(true),
  })
  .refine((a) => a.newConversation || a.handoff, {
    path: ["newConversation"],
    message: "Choose at least one alert, or turn alerts off.",
  });
export type AgentAlerts = z.infer<typeof AgentAlerts>;

/**
 * ADR-130 §4: when the customer goes quiet after the agent's reply, the conversation goes to a
 * person, once. `message` is sent to the customer first; `note` tells the person why.
 */
export const AgentFollowUp = z.strictObject({
  minutes: z.number().int().min(1).max(1440),
  message: z.string().trim().max(1000).default(""),
  note: z.string().trim().max(1000).default(""),
});
export type AgentFollowUp = z.infer<typeof AgentFollowUp>;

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
    alerts: AgentAlerts.optional(),
    followUp: AgentFollowUp.optional(),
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
    for (const [i, t] of spec.tools.entries()) {
      claim(t.name, `tool "${t.name}"`, ["tools", i, "name"]);
      // The model calls a server's tools by their expanded names (ADR-109 §1), so those are claimed too.
      if (t.kind === "mcp")
        for (const s of t.allow) claim(mcpToolName(t.name, s), `tool "${t.name}"`, ["tools", i, "name"]);
      if (t.kind === "crm")
        for (const a of t.actions) claim(crmToolName(t.name, a), `tool "${t.name}"`, ["tools", i, "name"]);
    }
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
    // ADR-109 §1: a slow tool's own wait must fit in the turn, or the turn would cut it short. An
    // HTTP tool's wait counts once it is longer than the 10 s default, which every turn covers.
    const turnMs = spec.limits.turnSeconds * 1000;
    spec.tools.forEach((t, i) => {
      if (t.kind === "http" && t.timeoutMs > LIMITS.fetchTimeoutMs && t.timeoutMs >= turnMs)
        ctx.addIssue({
          code: "custom",
          path: ["tools", i, "timeoutMs"],
          message: `"${t.name}" may wait longer than the turn's ${spec.limits.turnSeconds} s; raise the turn's time limit`,
        });
      if (t.kind !== "mcp") return;
      t.pinned.forEach((p, j) => {
        if (p.timeoutMs !== undefined && p.timeoutMs >= turnMs)
          ctx.addIssue({
            code: "custom",
            path: ["tools", i, "pinned", j, "timeoutMs"],
            message: `"${p.name}" may wait longer than the turn's ${spec.limits.turnSeconds} s; raise the turn's time limit`,
          });
      });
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
/** Whether a tool can change something outside the conversation (ADR-128 §E). */
function toolWrites(tool: ToolSpec): boolean {
  switch (tool.kind) {
    case "http":
      return tool.method !== "GET";
    case "mcp":
      return true;
    case "code":
      return USES_NETWORK.test(tool.source);
    case "table":
      return tool.access === "read_write";
    case "crm":
      return tool.actions.some((a) => a !== "find_deals");
    case "connector":
      return connectorActionWrites(tool.action);
    default:
      return false;
  }
}

/**
 * ADR-128 §E: the tools that can change something and run with nobody confirming. Publish lists them
 * and asks the builder to accept that, so the trade is a choice rather than a default nobody saw.
 */
export function unconfirmedWriteTools(spec: Pick<AgentSpec, "tools">): ToolSpec[] {
  return spec.tools.filter((t) => t.approval === "never" && toolWrites(t));
}

/** Tools that wait for someone's agreement: a person's (`always`) or the customer's (`confirm`). */
export function approvalTools(spec: AgentSpec): string[] {
  return spec.tools.filter((t) => t.approval !== "never").map((t) => t.name);
}

/** Tools the customer confirms in the conversation (ADR-128 step 2). */
export function confirmTools(spec: AgentSpec): string[] {
  return spec.tools.filter((t) => t.approval === "confirm").map((t) => t.name);
}

/** A secret an agent reads, and the tools that read it. */
export interface AgentSecret {
  name: string;
  tools: string[];
}

/**
 * The secrets a spec names (ADR-099 §2): HTTP tool headers, MCP server headers and auth. For an agent these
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
    if (tool.kind === "mcp") {
      for (const value of Object.values(tool.headers))
        if (typeof value !== "string" && "secret" in value) add(value.secret, tool.name);
      if (tool.auth) add(tool.auth.secret, tool.name);
    }
  }
  return [...byName.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, tools]) => ({ name, tools }));
}
