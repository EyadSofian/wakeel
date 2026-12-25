import { createHash } from "node:crypto";
import {
  type AgentPorts,
  type CheckpointStore,
  type EndUserRecord,
  type HttpRequest,
  type McpServer,
  type McpServerTarget,
  type McpSessionCache,
  maskList,
  maskValues,
  mcpClient,
  mcpSessionCache,
} from "@wakeel/agents";
import type { DatabasePort, MailPort } from "@wakeel/connectors";
import { AppError, type Json, type ModelSpec, type PageMeta, type ToolHeaderValue } from "@wakeel/contracts";
import {
  type Database,
  deleteCheckpointThread,
  getCheckpoint,
  getTable,
  type Keyring,
  listCheckpoints,
  listCheckpointWrites,
  type ObjectStore,
  putCheckpoint,
  putCheckpointWrites,
  runTableOperation,
} from "@wakeel/db";
import type { LlmClient } from "@wakeel/llm";
import { lexicalTokens } from "@wakeel/retrieval";
import type { CodePort } from "@wakeel/sandbox-client";
import { z } from "zod";
import { connectorPort } from "./connector-port";
import { crmPort } from "./crm-port";
import { imagePort } from "./image-port";

/**
 * The agent runtime's ports in the worker (ADR-079 §1): models through the model layer (workspace
 * keys, usage events), knowledge through the shared retrieval service, tables through the table
 * runtime (writes only in live conversations), HTTP through egress (never directly: CLAUDE.md §9),
 * code through the sandbox, and conversation memory in our own checkpoint tables.
 */

export interface AgentTurnContext {
  workspaceId: string;
  botId: string;
  conversationId: string;
  turnId: string;
  epoch: number;
  mode: "live" | "emulator" | "eval";
}

export interface KnowledgeSearch {
  search(raw: unknown): Promise<{
    passages: { title: string; text: string; score: number; documentId?: string; page?: PageMeta }[];
  }>;
}

export interface AgentPortDeps {
  db: Database;
  keyring?: Keyring;
  onConnectorConnection?(tool: string, name: string): void;
  llm: Pick<LlmClient, "chatModel"> & Partial<Pick<LlmClient, "generateImage">>;
  /** ADR-120 §2: where generated images are kept. Absent: image cards fail with a code. */
  images?: Pick<ObjectStore, "put" | "presignGet">;
  knowledge: KnowledgeSearch;
  code: CodePort;
  /** Plaintext of a workspace secret (Variables → Secrets), or `undefined` when there is none. */
  secret(name: string): Promise<string | undefined>;
  /**
   * ADR-107 §2: the end user's credential for this turn, when the host app sent one that has not
   * expired. Only HTTP headers that ask for it receive it.
   */
  credential?: string;
  /**
   * ADR-110 §3: the end user this turn answers, loaded with the turn in the conversation's own
   * workspace. Bound HTTP tool fields read only this.
   */
  endUser?: EndUserRecord;
  /**
   * Plaintext the model must never read back: the bot's secret values and the credential
   * (ADR-107 §2). Masked in HTTP bodies and MCP results (ADR-109 §3).
   */
  redact?: readonly string[];
  /** POST /v1/fetch on the egress service. */
  egress(request: EgressRequest): Promise<{ status: number; body: Uint8Array; headers: Record<string, string> }>;
  /** ADR-130: POST /v1/mail on the egress service. Absent: e-mail cards fail with a code. */
  mail?(workspaceId: string): MailPort;
  /** ADR-137: POST /v1/query on the egress service. Absent: lookup tools fail with a code. */
  databases?(workspaceId: string): DatabasePort;
  handoff(reason: string, summary: string): Promise<void>;
  now(): Date;
  /** MCP sessions; the process-wide cache when absent. */
  mcpSessions?: McpSessionCache;
}

/** One cache per worker process: a warm worker pays the MCP handshake once per server (ADR-109 §3). */
const MCP_SESSIONS = mcpSessionCache({ ttlMs: 10 * 60_000 });

export interface EgressRequest {
  workspaceId: string;
  url: string;
  method: HttpRequest["method"];
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  signal: AbortSignal;
}

/** Turns an HTTP body into what the model reads: JSON when it is JSON, otherwise text. */
export function bodyAsJson(body: Uint8Array): Json {
  const text = Buffer.from(body).toString("utf8");
  try {
    return JSON.parse(text) as Json;
  } catch {
    return text;
  }
}

/**
 * Header values of a calling tool, HTTP or MCP, resolved in one place (ADR-109 §5): written values
 * as they are, secrets from the bot's values, the end user's credential (ADR-107 §2). `secrets` collects the plaintext it read, so the
 * caller can mask it. Every value read goes into `secrets` too, so it is masked.
 */
export async function resolveHeaders(
  headers: Record<string, ToolHeaderValue>,
  deps: Pick<AgentPortDeps, "secret" | "credential">,
  secrets: string[] = [],
) {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value === "string") out[name] = value;
    else if ("endUser" in value) {
      if (!deps.credential) throw new AppError("agent_credential_missing");
      out[name] = `${value.prefix ?? ""}${deps.credential}`;
      secrets.push(deps.credential);
    } else {
      const plain = await deps.secret(value.secret);
      if (plain === undefined) throw new AppError("agent_secret_missing", { key: value.secret });
      out[name] = plain;
      secrets.push(plain);
    }
  }
  return out;
}

/**
 * A service that reflects a header in its answer (an error page that prints the request, say) must
 * not hand the credential or a secret to the model: every occurrence becomes `[redacted]`.
 */
export function redactBody(body: Uint8Array, values: readonly string[]): Uint8Array {
  const needles = values.filter((v) => v.length >= 4);
  if (needles.length === 0) return body;
  let text = Buffer.from(body).toString("utf8");
  let changed = false;
  for (const needle of needles) {
    if (!text.includes(needle)) continue;
    text = text.split(needle).join("[redacted]");
    changed = true;
  }
  return changed ? new TextEncoder().encode(text) : body;
}

export function agentPorts(deps: AgentPortDeps, turn: AgentTurnContext): AgentPorts {
  // Table receipts are keyed by step and ordinal (migration 0019); each tool call is one step.
  const steps = new Map<string, number>();
  const ordinals = new Map<number, number>();
  const stepOf = (key: string) => {
    let step = steps.get(key);
    if (step === undefined) {
      step = steps.size + 1;
      steps.set(key, step);
    }
    return step;
  };

  // ADR-109 §3: an MCP server is reached only through egress, like an HTTP tool.
  const mcp = mcpClient({
    cache: deps.mcpSessions ?? MCP_SESSIONS,
    send: async (request) => {
      const response = await deps.egress({
        workspaceId: turn.workspaceId,
        url: request.url,
        method: "POST",
        headers: request.headers,
        body: request.body,
        timeoutMs: request.timeoutMs,
        signal: request.signal,
      });
      return { status: response.status, headers: response.headers, body: Buffer.from(response.body).toString("utf8") };
    },
  });
  const mcpTarget = async (
    server: McpServer,
    idempotencyKey?: string,
  ): Promise<{ target: McpServerTarget; mask: string[] }> => {
    const used: string[] = [];
    const headers = await resolveHeaders(
      { ...server.headers, ...(server.auth ? { Authorization: server.auth } : {}) },
      deps,
      used,
    );
    if (server.auth) headers["Authorization"] = `Bearer ${headers["Authorization"]}`;
    // A session belongs to one workspace, address and set of credentials; the key holds a hash, not them.
    const key = createHash("sha256")
      .update(JSON.stringify([turn.workspaceId, server.url, Object.entries(headers).sort()]))
      .digest("hex");
    return {
      target: {
        url: server.url,
        headers: { ...headers, ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) },
        timeoutMs: server.timeoutMs,
        key,
      },
      mask: maskList([...used, ...(deps.redact ?? [])]),
    };
  };

  return {
    chatModel: (model: ModelSpec, purpose) =>
      deps.llm.chatModel({
        model: model.id,
        reasoning: model.reasoning,
        ...(model.temperature === undefined ? {} : { temperature: model.temperature }),
        // ADR-131: customers write all day; a Studio test is one sitting, which 30 minutes covers.
        ...(turn.mode === "live" ? { promptCache: "12h" as const } : {}),
        purpose: `agent.${purpose}`,
        context: {
          workspaceId: turn.workspaceId,
          mode: turn.mode,
          botId: turn.botId,
          conversationId: turn.conversationId,
          turnId: turn.turnId,
        },
      }),
    knowledge: {
      async search({ kbId, query, topK }) {
        const { passages } = await deps.knowledge.search({ query, kbIds: [kbId], topK, expand: "neighbours" });
        // ADR-093 §2: the document and its page travel with the passage, so the agent can show a card.
        return passages.map((p) => ({
          text: p.text,
          source: p.title,
          score: p.score,
          ...(p.documentId ? { documentId: p.documentId } : {}),
          ...(p.page ? { page: p.page } : {}),
        }));
      },
    },
    tables: {
      async describe(tableId) {
        const table = await deps.db.withWorkspace(turn.workspaceId, (tx) =>
          getTable(tx, { botId: turn.botId, tableId }),
        );
        return {
          name: table.name,
          columns: table.columns.map((c) => ({
            name: c.name,
            type: c.type,
            ...(c.description ? { description: c.description } : {}),
          })),
        };
      },
      async execute(call) {
        const step = stepOf(call.idempotencyKey);
        const ordinal = (ordinals.get(step) ?? 0) + 1;
        ordinals.set(step, ordinal);
        try {
          const result = await deps.db.withWorkspace(turn.workspaceId, (tx) =>
            runTableOperation(
              tx,
              { ...turn, step, ordinal },
              { ...call, idempotencyKey: `${turn.turnId}:${step}` },
              (text) => lexicalTokens(text).join(" "),
            ),
          );
          return result.value;
        } catch (error) {
          if (error instanceof z.ZodError)
            throw new AppError("validation_failed", {}, { detail: "Check the table operation arguments." });
          throw error;
        }
      },
    },
    ...(deps.keyring ? { connector: connectorPort({ ...deps, keyring: deps.keyring }, turn) } : {}),
    ...(deps.images && deps.llm.generateImage
      ? {
          image: imagePort(
            { db: deps.db, llm: { generateImage: deps.llm.generateImage }, store: deps.images, now: deps.now },
            turn,
          ),
        }
      : {}),
    http: {
      async send(request) {
        const headers = await resolveHeaders(request.headers, deps);
        const hasBody = request.body !== undefined;
        const response = await deps.egress({
          workspaceId: turn.workspaceId,
          url: request.url,
          method: request.method,
          headers: {
            accept: "application/json",
            ...(hasBody ? { "content-type": "application/json" } : {}),
            "idempotency-key": request.idempotencyKey,
            ...headers,
          },
          ...(hasBody ? { body: JSON.stringify(request.body) } : {}),
          timeoutMs: request.timeoutMs,
          signal: request.signal,
        });
        return {
          status: response.status,
          body: bodyAsJson(
            redactBody(response.body, [...(deps.redact ?? []), ...(deps.credential ? [deps.credential] : [])]),
          ),
        };
      },
    },
    mcp: {
      async list({ server, signal }) {
        const { target } = await mcpTarget(server);
        return (await mcp.listTools(target, signal)).tools;
      },
      async call({ server, tool, args, idempotencyKey, signal }) {
        const { target, mask } = await mcpTarget(server, idempotencyKey);
        try {
          return maskValues(await mcp.callTool(target, tool, args, signal), mask);
        } catch (err) {
          // A server may repeat what it was sent in its error; the message reaches the trace.
          if (err instanceof AppError && err.code === "agent_mcp_failed")
            throw new AppError("agent_mcp_failed", maskValues(err.params, mask));
          throw err;
        }
      },
    },
    code: {
      async run({ source, input, idempotencyKey }) {
        const outcome = await deps.code.run({
          // The tool's input is `input`; the rest of the guest API (fetch through egress, log) is the same.
          source: `const input = event.input;\n${source}`,
          scopes: { event: { input } },
          timeoutMs: 5_000,
          memoryMb: 64,
          idempotencyKey,
          secretKeys: [],
        });
        if (!outcome.ok) throw new AppError("agent_code_failed", { message: outcome.message.slice(0, 200) });
        return outcome.value;
      },
    },
    handoff: async ({ reason, summary }) => deps.handoff(reason, summary),
    crm: crmPort({
      db: deps.db,
      workspaceId: turn.workspaceId,
      botId: turn.botId,
      conversationId: turn.conversationId,
      now: deps.now,
    }),
    ...(deps.endUser ? { endUser: deps.endUser } : {}),
    now: deps.now,
  };
}

/** The checkpoint store on our tables, one transaction per call, inside the workspace. */
export function dbCheckpointStore(db: Database, workspaceId: string): CheckpointStore {
  const tx = <T>(fn: Parameters<Database["withWorkspace"]>[1]) => db.withWorkspace(workspaceId, fn) as Promise<T>;
  return {
    get: (threadId, ns, id) => tx((t) => getCheckpoint(t, threadId, ns, id)),
    list: (input) => tx((t) => listCheckpoints(t, input)),
    put: (c) => tx((t) => putCheckpoint(t, c)),
    writes: (threadId, ns, checkpointId) => tx((t) => listCheckpointWrites(t, threadId, ns, checkpointId)),
    putWrites: (writes) => tx((t) => putCheckpointWrites(t, writes)),
    deleteThread: (threadId) => tx((t) => deleteCheckpointThread(t, threadId)),
  };
}
