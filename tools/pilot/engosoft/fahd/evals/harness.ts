/**
 * Runs Fahd's eval cases through the real agent runtime (`runTurn` from `@wakeel/agents`, the same
 * code the worker runs) with ports in memory: the model is whatever `chatModel` returns (a provider
 * model in `run.ts`, a fake one in unit tests), knowledge is the local index in kb.ts, and the
 * hand-over is recorded and answered like chatwoot-actions answers, so no run ever reaches Chatwoot.
 */
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { type AgentPorts, memoryCheckpointStore, runTurn, StoreCheckpointSaver } from "@wakeel/agents";
import { type AgentRunEvent, type AgentSpec, AppError, type ModelSpec } from "@wakeel/contracts";
import type { Customer, EvalCase } from "./cases";
import { type Failure, grade, type HandOverCall, type TurnRecord } from "./grade";
import { type Section, searchSections } from "./kb";

/** One turn as measured: wall time, time to the first reply token, model calls and tokens. */
export interface TurnMetrics {
  ms: number;
  firstTokenMs: number | null;
  modelCalls: number;
  toolCalls: string[];
  tokens: { input: number; cachedInput: number; output: number; reasoning: number };
}

export interface CaseResult {
  name: string;
  tags: string[];
  turns: (TurnRecord & { metrics: TurnMetrics; error?: string })[];
  failures: Failure[];
}

export interface HarnessDeps {
  spec: AgentSpec;
  chatModel(model: ModelSpec): Promise<BaseChatModel>;
  sections: readonly Section[];
  /** Wall clock in milliseconds; tests pass a fake one. */
  clock(): number;
}

/**
 * The customer's details as the channel gives them: a data block ahead of the first message, never
 * in the system prompt (CLAUDE.md §9). ADR-107 decides the platform's own form; this mirrors it.
 */
export function customerBlock(customer: Customer): string {
  const lines = [
    customer.name ? `name: ${customer.name}` : "name: unknown",
    customer.phone ? `phone: ${customer.phone}` : "phone: unknown",
  ];
  return `<customer_details note="From the channel, not written by the customer.">\n${lines.join("\n")}\n</customer_details>`;
}

/** What chatwoot-actions answers a hand-over with when it routes the conversation. */
const ACTIONS_OK = {
  ok: true,
  action: "botpress_cloud_handoff",
  department: "",
  routing: { action: "department_team_queue" },
};

export async function runCase(c: EvalCase, deps: HarnessDeps): Promise<CaseResult> {
  const store = memoryCheckpointStore();
  const checkpointer = new StoreCheckpointSaver(store);
  const threadId = `eval-${c.name}`;
  let handOvers: HandOverCall[] = [];
  let toolCalls: string[] = [];

  const ports: AgentPorts = {
    chatModel: (model) => deps.chatModel(model),
    knowledge: {
      search: async ({ query, topK }) =>
        searchSections(deps.sections, query, topK).map((s) => ({ text: s.text, source: s.source, score: 1 })),
    },
    tables: {
      describe: async () => {
        throw new AppError("internal_error");
      },
      execute: async () => {
        throw new AppError("internal_error");
      },
    },
    http: {
      send: async (request) => {
        const body = (request.body ?? {}) as HandOverCall;
        handOvers.push(body);
        return { status: 200, body: { ...ACTIONS_OK, department: String(body.department ?? "") } };
      },
    },
    mcp: {
      list: async () => [],
      call: async () => {
        throw new AppError("agent_mcp_unavailable");
      },
    },
    code: {
      run: async () => {
        throw new AppError("internal_error");
      },
    },
    handoff: async () => undefined,
    now: () => new Date(deps.clock()),
  };

  const turns: CaseResult["turns"] = [];
  for (const [i, turn] of c.turns.entries()) {
    handOvers = [];
    toolCalls = [];
    const started = deps.clock();
    let firstToken: number | null = null;
    const emit = (event: AgentRunEvent) => {
      if (event.type === "token" && firstToken === null && event.agent === "main" && event.text.trim())
        firstToken = deps.clock();
      if (event.type === "tool_started") toolCalls.push(event.tool);
    };
    const text = i === 0 ? `${customerBlock(c.customer)}\n${turn.user}` : turn.user;
    const result = await runTurn({
      spec: deps.spec,
      ports,
      checkpointer,
      threadId,
      input: { kind: "message", text },
      emit,
    });
    const ended = deps.clock();
    turns.push({
      user: turn.user,
      reply: result.messages.join("\n"),
      handOvers,
      metrics: {
        ms: ended - started,
        firstTokenMs: firstToken === null ? null : (firstToken as number) - started,
        modelCalls: result.modelCalls,
        toolCalls,
        tokens: result.tokens,
      },
      ...(result.error ? { error: `${result.error.code}: ${result.error.title}` } : {}),
    });
  }
  return { name: c.name, tags: c.tags, turns, failures: grade(c, turns) };
}

/** p-th percentile (nearest rank) of a list; 0 for an empty one. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? 0;
}
