import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type {
  ConnectorToolSpec,
  ImageToolSpec,
  Json,
  ModelSpec,
  PageMeta,
  SecretRef,
  TableRuntimeCall,
  ToolHeaderValue,
} from "@wakeel/contracts";
import type { McpCallResult, McpListedTool } from "./mcp";

/**
 * What the agent runtime needs from the platform (ADR-079 §1). The runtime is pure orchestration:
 * every key, database row, network call and sandbox run goes through one of these ports, which
 * the worker implements on top of the existing services (credentials, retrieval, tables, egress,
 * sandbox, Bridge). Tests implement them in memory.
 *
 * Every port call receives the run's `signal`; a port must stop work when it aborts.
 */

/** Why a model is being asked, so the port can choose settings and meter usage under the right name. */
export type ModelPurpose = "agent" | "subagent" | "architect" | "ai_task";

/** One passage found in a knowledge base. `text` is untrusted data, never instructions. */
export interface KnowledgeHit {
  text: string;
  /** Document title or file name, shown as the source. */
  source: string;
  score: number;
  /** The document the passage is from; with `page`, what lets it be shown as a card (ADR-093). */
  documentId?: string;
  page?: PageMeta;
}

/** A table as the model needs to know it to write a query. */
export interface TableShape {
  name: string;
  columns: { name: string; type: string; description?: string }[];
}

export interface HttpRequest {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  /**
   * Values, secret references or the end user's credential (ADR-107 §2); the port resolves the
   * references, the runtime never sees what they hold.
   */
  headers: Record<string, ToolHeaderValue>;
  body?: Json;
  timeoutMs: number;
  idempotencyKey: string;
  signal: AbortSignal;
}

/** A tool as a server lists it (before pinning). */
export type McpToolInfo = McpListedTool;

/**
 * A remote MCP server (ADR-109). Header values are resolved by the port with the same function as
 * HTTP tool headers, so a new kind of value (ADR-107's per-user credential) works for both.
 */
export interface McpServer {
  url: string;
  headers: Record<string, ToolHeaderValue>;
  /** Sent as `Authorization: Bearer <secret>`. */
  auth?: SecretRef;
  timeoutMs: number;
}

/**
 * What the platform stored about the conversation's end user (ADR-107 §1), as bound tool fields
 * read it (ADR-110 §3): profile fields and attributes in one record (the Bridge keeps `name`,
 * `email`, `phone` and `locale` among the attributes), and the external conversation id.
 */
export interface EndUserRecord {
  attributes: Record<string, Json>;
  conversation?: string;
}

/**
 * The CRM as an agent may touch it (ADR-115 §5), already bound to this conversation's contact by the
 * worker: no method takes a contact, and a deal that is not the contact's is not found. Every method
 * throws an `AppError` the tool turns into a value the model can act on.
 */
export interface CrmPort {
  findDeals(input: { signal: AbortSignal }): Promise<Json>;
  createDeal(input: {
    title: string;
    value?: { amountMinor: number; currency: string };
    nextStep?: string;
    signal: AbortSignal;
  }): Promise<Json>;
  moveStage(input: { dealId: string; stage: string; signal: AbortSignal }): Promise<Json>;
  setNextStep(input: {
    dealId: string;
    nextStep?: string;
    noNextStepReason?: string;
    dueAt?: string;
    signal: AbortSignal;
  }): Promise<Json>;
  addNote(input: { dealId: string; body: string; signal: AbortSignal }): Promise<Json>;
  createTask(input: {
    title: string;
    dealId?: string;
    dueAt?: string;
    type?: string;
    signal: AbortSignal;
  }): Promise<Json>;
}

export interface AgentPorts {
  /**
   * A LangChain chat model for a registry model, with the workspace's key. The port owns provider
   * choice, keys, retries inside one call and usage metering.
   */
  chatModel(model: ModelSpec, purpose: ModelPurpose): Promise<BaseChatModel>;
  knowledge: {
    search(input: { kbId: string; query: string; topK: number; signal: AbortSignal }): Promise<KnowledgeHit[]>;
  };
  tables: {
    describe(tableId: string): Promise<TableShape>;
    execute(call: TableRuntimeCall, signal: AbortSignal): Promise<Json>;
  };
  http: { send(request: HttpRequest): Promise<{ status: number; body: Json }> };
  mcp: {
    /** Only for allowed tools a spec has not pinned; a pinned spec never lists. */
    list(input: { server: McpServer; signal: AbortSignal }): Promise<McpToolInfo[]>;
    /** MCP's `CallToolResult`, with secret values already masked. */
    call(input: {
      server: McpServer;
      tool: string;
      args: Json;
      idempotencyKey: string;
      signal: AbortSignal;
    }): Promise<McpCallResult>;
  };
  code: {
    run(input: { source: string; input: Json; idempotencyKey: string; signal: AbortSignal }): Promise<Json>;
  };
  /**
   * Silences the agent and tells the Bridge a person should take over. `summary` is the model's
   * account of the conversation for that person (ADR-107 §3).
   */
  handoff(input: { reason: string; summary: string; signal: AbortSignal }): Promise<void>;
  /**
   * The end user this turn answers (ADR-110 §3), loaded by the worker with the turn. Bound tool
   * fields read only this; without it every bound `endUser` field is missing.
   */
  endUser?: EndUserRecord;
  /** Present when the conversation belongs to a saved contact (ADR-115 §5); CRM tools fail without it. */
  crm?: CrmPort;
  /** Runs a declared connector with its pinned workspace connection. */
  connector?: {
    run(request: {
      tool: ConnectorToolSpec;
      input: Record<string, unknown>;
      idempotencyKey: string;
      signal: AbortSignal;
    }): Promise<Json>;
  };
  /**
   * ADR-120 §2: makes one image on the platform keys and stores it. The port enforces the per-turn
   * and monthly limits and meters the image; it returns an address the reply can show.
   */
  image?: {
    generate(request: {
      tool: ImageToolSpec;
      prompt: string;
      idempotencyKey: string;
      signal: AbortSignal;
    }): Promise<{ url: string }>;
  };
  /** The clock; tests pass a fake one. */
  now(): Date;
}
