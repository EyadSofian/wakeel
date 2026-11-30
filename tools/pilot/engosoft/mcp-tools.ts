/**
 * Turns a pinned snapshot of an MCP server's `tools/list` into Autonomous Node code tools, one per
 * MCP tool, so every tool the model can call is listed on the node (CLAUDE.md §9: no implicit tools).
 * Each tool posts one JSON-RPC `tools/call` through the sandbox's `fetch` (and so through egress),
 * with the server URL and bearer token from config variables, never from the definition.
 *
 * The snapshot is pinned on purpose: a server that adds or changes a tool does not change what the
 * bot can do until someone rebuilds it and reviews the diff.
 */
import { checkJsonSchema, JSON_SCHEMA_KEYWORDS, newElementId, type Tool } from "@wakeel/contracts";

export type CodeTool = Extract<Tool, { type: "code" }>;

export interface McpToolSnapshot {
  name: string;
  description?: string;
  inputSchema: { type?: string; properties?: Record<string, unknown>; required?: string[] };
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
}

/** The argument every Engosoft MCP call carries: the user's own words, for the workspace audit log. */
const AUDIT_ARGUMENT = "user_message";
const DESCRIPTION_MAX = 1_000;
const KEEP = new Set<string>(JSON_SCHEMA_KEYWORDS);
const DATE_PATTERN = "^\\d{4}-\\d{2}-\\d{2}$";

/** `list_projects` → `listProjects`: the platform's tool names are JavaScript identifiers. */
export function toolName(mcpName: string): string {
  return mcpName.replace(/[_-]+([a-z0-9])/gu, (_, c: string) => c.toUpperCase()).replace(/[^A-Za-z0-9_]/gu, "");
}

/**
 * The platform accepts a JSON Schema subset (packages/contracts/src/json-schema.ts). Keywords
 * outside it are dropped; a date `pattern` becomes `format: "date"`, and a free-form object
 * (`additionalProperties`) becomes a plain object whose description says what it holds.
 */
export function toSubset(schema: unknown): unknown {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(src)) {
    if (!KEEP.has(key)) continue;
    if (key === "properties" && value && typeof value === "object") {
      out[key] = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toSubset(v)]));
    } else if (key === "items") out[key] = toSubset(value);
    else if (key === "description" && typeof value === "string") out[key] = value.slice(0, DESCRIPTION_MAX);
    else out[key] = value;
  }
  if (src["pattern"] === DATE_PATTERN && out["type"] === "string" && !out["format"]) out["format"] = "date";
  if (src["additionalProperties"] && out["type"] === "object" && !out["properties"]) {
    const note = "Free-form key/value pairs.";
    out["description"] = out["description"] ? `${out["description"]} ${note}` : note;
  }
  return out;
}

function description(tool: McpToolSnapshot, writes: boolean): string {
  const base = (tool.description ?? tool.name).replace(/\s+/gu, " ").trim();
  const prefix = writes
    ? "WRITES to the company workspace: call only after the user asked for it and confirmed the exact details. "
    : "";
  const text = `${prefix}${base}`;
  return text.length > DESCRIPTION_MAX ? `${text.slice(0, DESCRIPTION_MAX - 1)}…` : text;
}

/**
 * The tool body. `user_message` is the user's own last message (`event.text`), as the server's
 * audit log asks, so the model cannot paraphrase or invent it. A tool error or a non-2xx answer is
 * thrown with the server's own text, which the model reads as feedback and must report, not hide.
 */
function source(mcpName: string, retry: boolean): string {
  return `const said = typeof event === "object" && event && typeof event.text === "string" && event.text.trim() ? event.text : "(no user message: called by the bot)";
const request = {
  method: "POST",
  headers: {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: "Bearer " + env.QODO_MCP_TOKEN,
  },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: ctx.idempotencyKey,
    method: "tools/call",
    params: { name: ${JSON.stringify(mcpName)}, arguments: { ...input, ${AUDIT_ARGUMENT}: said } },
  }),
};
let res;
try {
  res = await fetch(env.QODO_MCP_URL, request);
} catch (error) {
  // A read that timed out is asked once more: Insights Hub answers a cold month range in 2 s the
  // second time. A write is never repeated.
  if (!${retry}) throw error;
  res = await fetch(env.QODO_MCP_URL, request);
}
if (!res.ok) throw new Error("The Engosoft workspace answered HTTP " + res.status + ". Say the data could not be read right now; do not guess figures.");
const body = await res.json();
if (body.error) throw new Error("The Engosoft workspace refused the call: " + (body.error.message || "unknown error") + ". Do not guess figures.");
const text = (body.result && Array.isArray(body.result.content) ? body.result.content : [])
  .filter((c) => c && c.type === "text")
  .map((c) => c.text)
  .join("\\n");
if (body.result && body.result.isError) throw new Error("The tool reported an error: " + text.slice(0, 2000));
try {
  return JSON.parse(text);
} catch {
  return text;
}`;
}

export function mcpCodeTools(snapshot: readonly McpToolSnapshot[]): CodeTool[] {
  return snapshot.map((tool) => {
    const writes = tool.annotations?.readOnlyHint !== true;
    const properties = { ...(tool.inputSchema.properties ?? {}) };
    delete properties[AUDIT_ARGUMENT];
    const required = (tool.inputSchema.required ?? []).filter((r) => r !== AUDIT_ARGUMENT);
    const input = toSubset({
      type: "object",
      properties,
      ...(required.length > 0 ? { required } : {}),
    }) as Record<string, unknown>;
    const issues = checkJsonSchema(input);
    if (issues.length > 0) throw new Error(`${tool.name}: ${issues.map((i) => `${i.path} ${i.message}`).join("; ")}`);
    return {
      id: newElementId("tool"),
      type: "code",
      name: toolName(tool.name),
      description: description(tool, writes),
      input,
      source: source(tool.name, !writes),
      sideEffects: writes,
      // Insights Hub answers in up to ~6 s and a dashboard refresh can take minutes; past 60 s the
      // model is better off telling the user than waiting.
      timeoutMs: tool.name === "insights_refresh_data" ? 60_000 : 30_000,
    } satisfies CodeTool;
  });
}
