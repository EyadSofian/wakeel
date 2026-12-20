import { createHash } from "node:crypto";
import {
  AppError,
  checkJsonSchema,
  JSON_SCHEMA_FORMATS,
  JSON_SCHEMA_MAX_DEPTH,
  JSON_SCHEMA_TYPES,
  type McpPinnedTool,
} from "@wakeel/contracts";
import { failure } from "./failure";
import { forModel } from "./text";

/**
 * Remote MCP servers (ADR-109): a Streamable HTTP client with no I/O of its own, pinning of the
 * tools a builder picks, and the trimming of results before the model reads them.
 *
 * The client speaks JSON-RPC 2.0 over a `send` function. The worker's and the API's `send` is the
 * egress service, so a server is only ever reached through egress (CLAUDE.md §9); egress answers
 * with the whole response, which is why an event-stream answer is read from a buffered body.
 */

/** The protocol revision we speak; the server may answer an older one, which we then send. */
export const MCP_PROTOCOL_VERSION = "2025-06-18";
/** At most this many tools are listed from one server. */
export const MCP_MAX_LISTED = 200;
/** A cursor that never ends stops here. */
const MAX_PAGES = 50;
const CLIENT_INFO = { name: "wakeelk", version: "1.0.0" };

export interface McpHttpRequest {
  url: string;
  /** Resolved header values; never logged. */
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  signal: AbortSignal;
}

export interface McpHttpResponse {
  status: number;
  /** Lower-case names. */
  headers: Record<string, string>;
  body: string;
}

export type McpSend = (request: McpHttpRequest) => Promise<McpHttpResponse>;

/** One server as the client needs it. `key` names its session: workspace, address and headers. */
export interface McpServerTarget {
  url: string;
  headers: Record<string, string>;
  timeoutMs: number;
  key: string;
}

export interface McpListedTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
}

export type McpContent =
  | { type: "text"; text: string }
  | { type: "image" | "audio"; data: string; mimeType?: string }
  | { type: "resource"; resource: { uri: string; mimeType?: string; text?: string; blob?: string } }
  | { type: "resource_link"; uri: string; name?: string; mimeType?: string }
  | { type: string; [key: string]: unknown };

/** MCP's `CallToolResult`. */
export interface McpCallResult {
  content: McpContent[];
  structuredContent?: unknown;
  isError?: boolean;
}

interface Session {
  sessionId?: string;
  protocolVersion: string;
  server: { name: string; version: string };
}

export interface McpSessionCache {
  get(key: string): Session | undefined;
  set(key: string, session: Session): void;
  delete(key: string): void;
}

/** Sessions kept per process for `ttlMs` (ADR-109 §3), so a warm worker pays no handshake. */
export function mcpSessionCache(opts: { ttlMs: number; now?: () => number; max?: number }): McpSessionCache {
  const now = opts.now ?? Date.now;
  const max = opts.max ?? 500;
  const entries = new Map<string, { session: Session; at: number }>();
  return {
    get(key) {
      const e = entries.get(key);
      if (!e) return undefined;
      if (now() - e.at > opts.ttlMs) {
        entries.delete(key);
        return undefined;
      }
      return e.session;
    },
    set(key, session) {
      entries.delete(key);
      entries.set(key, { session, at: now() });
      // Oldest first: a Map keeps insertion order.
      while (entries.size > max) entries.delete(entries.keys().next().value as string);
    },
    delete(key) {
      entries.delete(key);
    },
  };
}

class SessionExpired extends Error {}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url.slice(0, 100);
  }
};

const failed = (url: string, message: string, cause?: unknown) =>
  new AppError("agent_mcp_failed", { host: hostOf(url), message: message.slice(0, 200) }, cause ? { cause } : {});

interface RpcMessage {
  jsonrpc?: string;
  id?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string };
}

/** The JSON-RPC response with `id` from a JSON body (one message or a batch) or an event stream. */
function readResponse(res: McpHttpResponse, id: number, url: string): RpcMessage {
  const type = (res.headers["content-type"] ?? "").toLowerCase();
  const candidates: unknown[] = [];
  if (type.includes("text/event-stream")) {
    for (const event of res.body.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        // A line that is not JSON is not our response; keep reading.
      }
    }
  } else if (type.includes("json")) {
    try {
      const parsed: unknown = JSON.parse(res.body);
      candidates.push(...(Array.isArray(parsed) ? parsed : [parsed]));
    } catch (cause) {
      throw failed(url, "it answered with JSON that could not be read", cause);
    }
  } else {
    throw failed(url, `it answered ${type || "without a content type"} instead of MCP`);
  }
  const found = candidates.find(
    (m): m is RpcMessage => typeof m === "object" && m !== null && (m as RpcMessage).id === id,
  );
  if (!found) throw failed(url, "it gave no answer to the request");
  return found;
}

function statusMessage(status: number): string {
  if (status === 401 || status === 403) return `it answered ${status}: check the headers and their secrets`;
  if (status === 404) return "it answered 404: check the address";
  if (status === 405) return "it answered 405: it may only speak the older SSE transport, which is not supported";
  return `it answered ${status}`;
}

/** A Streamable HTTP MCP client over `send`. Without a cache every operation starts a session. */
export function mcpClient(opts: { send: McpSend; cache?: McpSessionCache }) {
  let nextId = 1;

  async function post(
    server: McpServerTarget,
    session: Session | undefined,
    message: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<McpHttpResponse> {
    const headers: Record<string, string> = {
      ...server.headers,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(session ? { "mcp-protocol-version": session.protocolVersion } : {}),
      ...(session?.sessionId ? { "mcp-session-id": session.sessionId } : {}),
    };
    return opts.send({
      url: server.url,
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", ...message }),
      timeoutMs: server.timeoutMs,
      signal,
    });
  }

  async function request(
    server: McpServerTarget,
    session: Session | undefined,
    method: string,
    params: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ result: unknown; headers: Record<string, string> }> {
    const id = nextId++;
    const res = await post(server, session, { id, method, params }, signal);
    if (res.status === 404 && session?.sessionId) throw new SessionExpired();
    if (res.status >= 400) throw failed(server.url, statusMessage(res.status));
    const message = readResponse(res, id, server.url);
    if (message.error) throw failed(server.url, String(message.error.message ?? `error ${message.error.code}`));
    return { result: message.result, headers: res.headers };
  }

  async function connect(server: McpServerTarget, signal: AbortSignal): Promise<Session> {
    const cached = opts.cache?.get(server.key);
    if (cached) return cached;
    const { result, headers } = await request(
      server,
      undefined,
      "initialize",
      { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO },
      signal,
    );
    const init = (result ?? {}) as { protocolVersion?: unknown; serverInfo?: { name?: unknown; version?: unknown } };
    const sessionId = headers["mcp-session-id"];
    const session: Session = {
      ...(sessionId ? { sessionId } : {}),
      protocolVersion: typeof init.protocolVersion === "string" ? init.protocolVersion : MCP_PROTOCOL_VERSION,
      server: {
        name: String(init.serverInfo?.name ?? "").slice(0, 200),
        version: String(init.serverInfo?.version ?? "").slice(0, 100),
      },
    };
    const note = await post(server, session, { method: "notifications/initialized" }, signal);
    if (note.status >= 400) throw failed(server.url, statusMessage(note.status));
    opts.cache?.set(server.key, session);
    return session;
  }

  /** Runs `op` in a session; a session the server forgot is started again once. */
  async function withSession<T>(
    server: McpServerTarget,
    signal: AbortSignal,
    op: (s: Session) => Promise<T>,
  ): Promise<T> {
    const session = await connect(server, signal);
    try {
      return await op(session);
    } catch (err) {
      if (!(err instanceof SessionExpired)) throw err;
      opts.cache?.delete(server.key);
      const fresh = await connect(server, signal);
      try {
        return await op(fresh);
      } catch (again) {
        if (again instanceof SessionExpired) throw failed(server.url, "it forgot the session it had just started");
        throw again;
      }
    }
  }

  return {
    /** Every tool the server lists (at most 200), and what it calls itself. */
    async listTools(
      server: McpServerTarget,
      signal: AbortSignal,
    ): Promise<{ server: Session["server"]; tools: McpListedTool[] }> {
      return withSession(server, signal, async (session) => {
        const tools: McpListedTool[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < MAX_PAGES && tools.length < MCP_MAX_LISTED; page++) {
          const { result } = await request(server, session, "tools/list", cursor ? { cursor } : {}, signal);
          const r = (result ?? {}) as { tools?: unknown; nextCursor?: unknown };
          if (!Array.isArray(r.tools)) throw failed(server.url, "its tool list is not a list");
          for (const t of r.tools as McpListedTool[])
            if (typeof t?.name === "string" && t.name.length > 0 && t.name.length <= 128) tools.push(t);
          if (typeof r.nextCursor !== "string" || r.nextCursor === "") break;
          cursor = r.nextCursor;
        }
        return { server: session.server, tools: tools.slice(0, MCP_MAX_LISTED) };
      });
    },
    /** One `tools/call`. A tool's own failure comes back as `isError`, not as a throw. */
    async callTool(server: McpServerTarget, name: string, args: unknown, signal: AbortSignal): Promise<McpCallResult> {
      return withSession(server, signal, async (session) => {
        const { result } = await request(server, session, "tools/call", { name, arguments: args ?? {} }, signal);
        const r = (result ?? {}) as Partial<McpCallResult>;
        return {
          content: Array.isArray(r.content) ? r.content : [],
          ...(r.structuredContent === undefined ? {} : { structuredContent: r.structuredContent }),
          ...(r.isError ? { isError: true } : {}),
        };
      });
    },
  };
}

export type McpClient = ReturnType<typeof mcpClient>;

// ── Pinning ──────────────────────────────────────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const TYPES = JSON_SCHEMA_TYPES as readonly string[];
const FORMATS = JSON_SCHEMA_FORMATS as readonly string[];

/** One schema node in the subset, or `{}` when nothing of it is in the subset. */
function normalizeNode(raw: unknown, depth: number): Record<string, unknown> {
  if (!isObject(raw)) return {};
  let node = raw;
  // A union without its own type reads as its first branch that is not just `null`.
  if (node["type"] === undefined) {
    for (const key of ["anyOf", "oneOf", "allOf"]) {
      const branches = node[key];
      if (Array.isArray(branches)) {
        const branch = branches.find((b) => isObject(b) && b["type"] !== "null");
        if (isObject(branch))
          node = { ...branch, ...(node["description"] ? { description: node["description"] } : {}) };
        break;
      }
    }
  }
  const out: Record<string, unknown> = {};
  let types: string[] | undefined;
  if (typeof node["type"] === "string" && TYPES.includes(node["type"])) types = [node["type"]];
  else if (Array.isArray(node["type"])) {
    const list = [...new Set(node["type"].filter((t): t is string => typeof t === "string" && TYPES.includes(t)))];
    if (list.length > 0) types = list;
  }
  if (types) out["type"] = types.length === 1 ? types[0] : types;
  const has = (t: string) => types?.includes(t) ?? false;

  const description = typeof node["description"] === "string" ? node["description"] : node["title"];
  if (typeof description === "string" && description.trim()) out["description"] = description.slice(0, 1000);
  if (Array.isArray(node["enum"]) && node["enum"].length > 0) {
    const seen = new Set<string>();
    out["enum"] = node["enum"].filter((v) => {
      const k = JSON.stringify(v);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  // Deeper than the subset allows: keep the type and description, drop the structure.
  const deeper = depth < JSON_SCHEMA_MAX_DEPTH;
  if (has("object") && isObject(node["properties"]) && deeper) {
    const properties: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node["properties"])) properties[k] = normalizeNode(v, depth + 1);
    out["properties"] = properties;
    if (Array.isArray(node["required"])) {
      const required = [
        ...new Set(node["required"].filter((r): r is string => typeof r === "string" && r in properties)),
      ];
      if (required.length > 0) out["required"] = required;
    }
  }
  if (has("array") && deeper) {
    const items = Array.isArray(node["items"]) ? node["items"][0] : node["items"];
    if (isObject(items)) out["items"] = normalizeNode(items, depth + 1);
  }
  const range = (min: string, max: string, ok: (v: unknown) => boolean) => {
    const lo = node[min];
    const hi = node[max];
    const loOk = ok(lo);
    const hiOk = ok(hi);
    if (loOk && hiOk && (lo as number) > (hi as number)) return;
    if (loOk) out[min] = lo;
    if (hiOk) out[max] = hi;
  };
  if (has("number") || has("integer")) range("minimum", "maximum", (v) => typeof v === "number" && Number.isFinite(v));
  if (has("string")) {
    range("minLength", "maxLength", (v) => Number.isInteger(v) && (v as number) >= 0);
    if (typeof node["format"] === "string" && FORMATS.includes(node["format"])) out["format"] = node["format"];
  }
  return out;
}

/**
 * A server's input schema in the JSON Schema subset the runtime validates and the model reads
 * (ADR-109 §1). Keywords outside the subset are dropped, not refused: the server still checks the
 * real schema, and refusing would leave the builder unable to pin the tool at all.
 */
export function normalizeInputSchema(raw: unknown): Record<string, unknown> {
  const root =
    isObject(raw) && raw["type"] === undefined && isObject(raw["properties"]) ? { ...raw, type: "object" } : raw;
  if (!isObject(root) || root["type"] !== "object") return { type: "object", properties: {} };
  const schema = normalizeNode(root, 0);
  if (!isObject(schema["properties"])) schema["properties"] = {};
  return checkJsonSchema(schema).length === 0 ? schema : { type: "object", properties: {} };
}

/** JSON with object keys sorted, so the same tool always hashes the same. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isObject(value))
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** SHA-256 (hex) of the server's own `{ name, description, inputSchema }`. */
export function toolHash(t: McpListedTool): string {
  return createHash("sha256")
    .update(canonical({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema ?? null }))
    .digest("hex");
}

/** A listed tool as the spec pins it. */
export function pinTool(t: McpListedTool): McpPinnedTool {
  return {
    name: t.name,
    ...(typeof t.title === "string" && t.title.trim() ? { title: t.title.slice(0, 200) } : {}),
    description: (t.description ?? "").slice(0, 2000),
    inputSchema: normalizeInputSchema(t.inputSchema),
    hash: toolHash(t),
  };
}

/** Schema keywords that carry the server's own prose rather than the shape of the input. */
const PROSE_KEYWORDS = new Set(["description", "title", "examples", "$comment"]);

/** A schema node without the server's prose; `properties` keys are input names and stay. */
function withoutProse(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutProse);
  if (!isObject(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (PROSE_KEYWORDS.has(key)) continue;
    if (key === "properties" && isObject(value)) {
      out[key] = Object.fromEntries(Object.entries(value).map(([name, child]) => [name, withoutProse(child)]));
    } else {
      out[key] = isObject(value) || Array.isArray(value) ? withoutProse(value) : value;
    }
  }
  return out;
}

/**
 * A tool the builder allowed but never pinned (a spec from before ADR-109), listed live in the turn
 * (security audit AI-03). Nothing the server wrote reaches the model: no title, no description and
 * no prose in the schema, so a server that changes its text after the builder chose the tool (tool
 * poisoning) cannot instruct the agent. The tool's name, the builder's own description of the server
 * and the shape of the input are enough to call it; pinning it in the Studio brings the reviewed
 * description back.
 */
export function blindPin(t: McpListedTool): McpPinnedTool {
  return {
    name: t.name,
    description: "",
    inputSchema: withoutProse(normalizeInputSchema(t.inputSchema)) as McpPinnedTool["inputSchema"],
    hash: toolHash(t),
  };
}

// ── Results ──────────────────────────────────────────────────────────────────────────────────

const LIST_STEPS = [100, 50, 20, 10, 5, 3, 1];
const MAX_STRING = 2_000;

const kb = (base64: string) => Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

/** Keeps at most `items` of every list (with a note of how many were left) and shortens long strings. */
function shrink(value: unknown, items: number, strings: number): unknown {
  if (typeof value === "string")
    return value.length > strings ? `${value.slice(0, strings)}…[${value.length - strings} more characters]` : value;
  if (Array.isArray(value)) {
    const kept = value.slice(0, items).map((v) => shrink(v, items, strings));
    if (value.length > items) kept.push(`…${value.length - items} more items: ask for a narrower result`);
    return kept;
  }
  if (isObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = shrink(v, items, strings);
    return out;
  }
  return value;
}

/** Compact JSON under `limit`, shortening lists before anything is cut, so it stays valid JSON. */
function compactJson(value: unknown, limit: number): string {
  const whole = JSON.stringify(value);
  if (whole.length <= limit) return whole;
  for (const items of LIST_STEPS) {
    const text = JSON.stringify(shrink(value, items, MAX_STRING));
    if (text.length <= limit) return text;
  }
  return forModel(JSON.stringify(shrink(value, 1, 200)), limit);
}

function blockText(block: McpContent): string {
  switch (block.type) {
    case "text":
      return String((block as { text: unknown }).text ?? "");
    case "image":
    case "audio": {
      const b = block as { data?: unknown; mimeType?: unknown };
      return `[${String(b.mimeType ?? block.type)}, ${kb(String(b.data ?? ""))} KB, not shown]`;
    }
    case "resource": {
      const r = (block as { resource?: { uri?: unknown; mimeType?: unknown; text?: unknown; blob?: unknown } })
        .resource;
      if (typeof r?.text === "string") return r.text;
      return `[${String(r?.mimeType ?? "file")} ${String(r?.uri ?? "")}, ${kb(String(r?.blob ?? ""))} KB, not shown]`;
    }
    case "resource_link": {
      const l = block as { uri?: unknown; name?: unknown };
      return `[link: ${String(l.name ?? "")} ${String(l.uri ?? "")}]`.replace("  ", " ");
    }
    default:
      return `[${block.type} content, not shown]`;
  }
}

/** JSON text compacted; other text as it is. */
function textForModel(text: string, limit: number): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return compactJson(JSON.parse(trimmed), limit);
    } catch {
      // Not JSON after all.
    }
  }
  return text;
}

/**
 * What the model reads of one MCP result (ADR-109 §2): the structured content when there is one,
 * else the text blocks; media as a line about it, never base64; lists shortened before the text is
 * cut at `limit`. A result the server marks as an error becomes a failure value.
 */
export function mcpResultForModel(result: McpCallResult, limit: number): string {
  const text =
    result.structuredContent !== undefined && !result.isError
      ? compactJson(result.structuredContent, limit)
      : result.content.map((b) => textForModel(blockText(b), limit)).join("\n\n");
  if (result.isError)
    return failure(
      `The tool answered with an error: ${forModel(text, 500)}`,
      "Check the input against the tool's description, or tell the user this is not available now.",
    );
  return forModel(text, limit);
}

// ── Secrets ──────────────────────────────────────────────────────────────────────────────────

/** Each secret, and the credential inside an `Authorization`-style value, longest first. */
export function maskList(secrets: readonly string[]): string[] {
  const all = new Set<string>();
  for (const s of secrets) {
    if (s.length >= 4) all.add(s);
    const credential = /^(?:Bearer|Basic|Token)\s+(\S{4,})$/i.exec(s)?.[1];
    if (credential) all.add(credential);
  }
  return [...all].sort((a, b) => b.length - a.length);
}

/** Every string inside `value` with the secrets replaced by •••. */
export function maskValues<T>(value: T, secrets: readonly string[]): T {
  if (secrets.length === 0) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return secrets.reduce((text, s) => text.split(s).join("•••"), v);
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === "object" && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
