import { AIMessage, type AIMessageChunk, type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { type BaseCheckpointSaver, Command } from "@langchain/langgraph";
import {
  AGENT_MAIN,
  type AgentRunEvent,
  type AgentSpec,
  type ApprovalDecision,
  type RunError,
  type RunTokens,
} from "@wakeel/contracts";
import { cardsFor, createCardLedger, createTagFilter, stripCardTags, type TagFilter } from "./cards";
import { type Approver, compileAgent } from "./compile";
import { confirmAnswer } from "./confirm";
import {
  changedContext,
  latestContext,
  plainUserText,
  type UserContextInput,
  userContextBlock,
  withContext,
} from "./context";
import type { Emit, TurnMeter } from "./middleware";
import type { AgentPorts } from "./ports";
import { isSmallTalk } from "./small-talk";
import { errorDetail, preview } from "./text";

/**
 * One turn of an agent (ADR-079 §1): compile the spec, stream the LangGraph run, and report what
 * happens as `AgentRunEvent`s. The conversation lives in the checkpointer under `threadId`, so the
 * caller sends only the new message, or the decisions for a paused approval.
 */

/**
 * A message turn may carry the host's user context (ADR-107 §1): the stored user and the message
 * metadata. Each part reaches the model only when it differs from what the thread last saw.
 */
export type TurnInput =
  | { kind: "message"; text: string; context?: UserContextInput }
  | { kind: "approval"; decisions: ApprovalDecision[] };

export interface RunTurnOptions {
  spec: AgentSpec;
  ports: AgentPorts;
  checkpointer: BaseCheckpointSaver;
  /** One thread per conversation. */
  threadId: string;
  input: TurnInput;
  emit: Emit;
  signal?: AbortSignal;
  /** Who can answer an approval here (ADR-128 step 3); a live channel passes `none`. */
  approver?: Approver;
}

export type TurnStatus = "completed" | "waiting_approval" | "stopped" | "failed";

export interface TurnResult {
  status: TurnStatus;
  /** What the user sees, in order. */
  messages: string[];
  /** Tool calls waiting for a decision, when `status` is `waiting_approval`; `confirm` when the customer decides. */
  pending: { callId: string; tool: string; args: Record<string, unknown>; confirm?: boolean }[];
  tokens: RunTokens;
  modelCalls: number;
  ms: number;
  error?: RunError;
}

/** Errors as people read them. */
export const RUN_ERRORS = {
  timeout: {
    code: "turn_timeout",
    title: "The agent ran out of time for this message",
    fix: "Ask again, or raise the turn time limit in the agent's settings.",
  },
  failed: {
    code: "turn_failed",
    title: "The agent could not answer this message",
    fix: "Open the run in Runs to see which step failed, then fix that tool or model setting.",
  },
  noPending: {
    code: "nothing_to_approve",
    title: "There is no action waiting for approval",
    fix: "Send a new message instead.",
  },
  decisions: {
    code: "approval_mismatch",
    title: "The decisions do not match the actions waiting for approval",
    fix: "Reload the conversation and decide on each waiting action.",
  },
} as const satisfies Record<string, RunError>;

/** `confirm`: the customer decides it in the conversation (ADR-128 step 2), not a person on the team. */
type PendingCall = { callId: string; tool: string; args: Record<string, unknown>; confirm?: boolean };

/** Tool calls of the last model message that wait for approval, in the order the middleware asks. */
function pendingFrom(messages: BaseMessage[], approvals: Set<string>): PendingCall[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as BaseMessage;
    if (AIMessage.isInstance(m)) {
      return (m.tool_calls ?? [])
        .filter((c) => approvals.has(c.name))
        .map((c) => ({ callId: c.id ?? "", tool: c.name, args: (c.args ?? {}) as Record<string, unknown> }));
    }
  }
  return [];
}

function isMainModelChunk(metadata: Record<string, unknown> | undefined): boolean {
  const ns = String(metadata?.["langgraph_checkpoint_ns"] ?? "");
  // The main agent's own model node; anything nested (a sub-agent run inside a tool) has "|" in it.
  return String(metadata?.["langgraph_node"] ?? "") === "model_request" && !ns.includes("|");
}

/** Runs one turn and returns what happened; every step is also reported through `emit` as it happens. */
export async function runTurn(opts: RunTurnOptions): Promise<TurnResult> {
  const { spec, ports } = opts;
  const startedAt = ports.now();
  const elapsed = () => Math.max(0, ports.now().getTime() - startedAt.getTime());
  const meter: TurnMeter = { tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 }, modelCalls: 0 };
  const timeout = AbortSignal.timeout(spec.limits.turnSeconds * 1000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const messages: string[] = [];
  const finish = (status: TurnStatus, pending: PendingCall[] = [], error?: RunError): TurnResult => {
    opts.emit({
      type: "run_finished",
      at: ports.now().toISOString(),
      ms: elapsed(),
      status,
      tokens: meter.tokens,
      ...(error ? { error } : {}),
    });
    return {
      status,
      messages,
      pending,
      tokens: meter.tokens,
      modelCalls: meter.modelCalls,
      ms: elapsed(),
      ...(error ? { error } : {}),
    };
  };

  try {
    // ADR-093: the page cards this turn's searches may show, and the tags taken out of the stream.
    const ledger = createCardLedger();
    const filters = new Map<string, TagFilter>();
    const stepCodes = new Map<string, string[]>();
    const sentCards = new Map<string, number>();
    // ADR-131 §5: the reply that opens a conversation carries the agent's own introduction, which the
    // fast model often leaves out; it answers small talk only once the conversation is under way.
    const smallTalk =
      opts.input.kind === "message" &&
      spec.model.fast !== undefined &&
      isSmallTalk(opts.input.text) &&
      (await opts.checkpointer.getTuple({ configurable: { thread_id: opts.threadId } })) !== undefined;
    const { agent, approvals, confirms, recursionLimit } = await compileAgent({
      spec,
      ports,
      checkpointer: opts.checkpointer,
      emit: opts.emit,
      signal,
      meter,
      ledger,
      smallTalk,
      ...(opts.approver ? { approver: opts.approver } : {}),
    });
    const config = { configurable: { thread_id: opts.threadId }, signal, recursionLimit };

    let input: { messages: BaseMessage[] } | Command;
    // ADR-128 step 2: a plain yes or no while the customer's confirmation is pending is their answer.
    const customerAnswer = async (text: string): Promise<ApprovalDecision[] | undefined> => {
      if (confirms.size === 0) return undefined;
      const reply = confirmAnswer(text);
      if (!reply) return undefined;
      const state = await agent.graph.getState(config);
      if (!state.tasks.some((t) => (t.interrupts ?? []).length > 0)) return undefined;
      const pending = pendingFrom((state.values as { messages?: BaseMessage[] }).messages ?? [], approvals);
      if (pending.length === 0 || !pending.every((p) => confirms.has(p.tool))) return undefined;
      return pending.map((p) => ({
        callId: p.callId,
        decision: reply,
        ...(reply === "reject"
          ? { note: "The customer cancelled this. Do not retry it; ask what they would like instead." }
          : {}),
      }));
    };
    const answered = opts.input.kind === "message" ? await customerAnswer(opts.input.text) : undefined;
    const decisions = opts.input.kind === "approval" ? opts.input.decisions : answered;

    if (opts.input.kind === "message" && !answered) {
      let block: string | undefined;
      if (opts.input.context) {
        const state = await agent.graph.getState(config);
        const seen = latestContext((state.values as { messages?: BaseMessage[] }).messages ?? []);
        block = userContextBlock(changedContext(opts.input.context, seen));
      }
      // The user's text is made inert before it goes in, so a typed block cannot pass as context (AI-01).
      input = { messages: [new HumanMessage(withContext(plainUserText(opts.input.text), block))] };
    } else {
      const state = await agent.graph.getState(config);
      const waiting = state.tasks.some((t) => (t.interrupts ?? []).length > 0);
      const pending = pendingFrom((state.values as { messages?: BaseMessage[] }).messages ?? [], approvals);
      if (!waiting || pending.length === 0) return finish("failed", [], RUN_ERRORS.noPending);
      const byId = new Map((decisions ?? []).map((d) => [d.callId, d]));
      if (pending.some((p) => !byId.has(p.callId))) return finish("failed", pending, RUN_ERRORS.decisions);
      input = new Command({
        resume: {
          decisions: pending.map((p) => {
            const d = byId.get(p.callId) as ApprovalDecision;
            return d.decision === "approve"
              ? { type: "approve" }
              : {
                  type: "reject",
                  message:
                    d.note ?? "The person declined this action. Do not retry it; ask what they would like instead.",
                };
          }),
        },
      });
    }

    const stream = await agent.stream(input as never, { ...config, streamMode: ["messages", "updates"] });
    let interrupted = false;
    for await (const chunk of stream as AsyncIterable<[string, unknown]>) {
      const [mode, data] = chunk;
      if (mode === "messages") {
        const [message, metadata] = data as [AIMessageChunk, Record<string, unknown>];
        const text = typeof message.content === "string" ? message.content : message.text;
        if (text && isMainModelChunk(metadata)) {
          const stepId = `${AGENT_MAIN}:${meter.modelCalls + 1}`;
          const filter = filters.get(stepId) ?? createTagFilter();
          filters.set(stepId, filter);
          const { text: shown, codes } = filter.push(text);
          if (shown) opts.emit({ type: "token", stepId, agent: AGENT_MAIN, text: shown });
          if (codes.length > 0) {
            // A card goes out as soon as its tag is complete, as a finished block (ADR-093 §4).
            const all = [...(stepCodes.get(stepId) ?? []), ...codes];
            stepCodes.set(stepId, all);
            const cards = cardsFor(all, ledger);
            if (cards.length > (sentCards.get(stepId) ?? 0)) {
              sentCards.set(stepId, cards.length);
              opts.emit({ type: "cards", stepId, cards });
            }
          }
        }
        continue;
      }
      const update = data as Record<string, unknown>;
      if ("__interrupt__" in update) {
        interrupted = true;
        continue;
      }
      for (const value of Object.values(update)) {
        const produced = (value as { messages?: BaseMessage[] } | null)?.messages ?? [];
        for (const m of produced) {
          if (!AIMessage.isInstance(m)) continue;
          // Text held back as a possible tag that never completed is shown before the message.
          for (const [stepId, filter] of filters) {
            const rest = filter.end();
            if (rest) opts.emit({ type: "token", stepId, agent: AGENT_MAIN, text: rest });
          }
          filters.clear();
          // The stored text and cards come from the whole reply, not the stream, so a fallback
          // model or a dropped chunk cannot leave a tag in the text or a card behind.
          const stripped = stripCardTags(m.text);
          const text = stripped.text.trim();
          const cards = cardsFor(stripped.codes, ledger);
          if (!text && cards.length === 0) continue;
          if (text) messages.push(text);
          const shownImages = new Set(cards.map((card) => card.imageUrl));
          const dropped = stripped.codes.filter(
            (c) =>
              !cards.some((card) => card.source?.documentId.endsWith(c)) &&
              !(c.toLowerCase().startsWith("img") && shownImages.has(ledger.resolve(c)?.imageUrl)),
          );
          opts.emit({
            type: "message",
            at: ports.now().toISOString(),
            text,
            ...(cards.length > 0 ? { cards } : {}),
            ...(dropped.length > 0 ? { droppedCards: dropped.slice(0, 20) } : {}),
          });
        }
      }
    }

    if (interrupted) {
      const state = await agent.graph.getState(config);
      const pending = pendingFrom((state.values as { messages?: BaseMessage[] }).messages ?? [], approvals).map((p) =>
        confirms.has(p.tool) ? { ...p, confirm: true } : p,
      );
      const event: AgentRunEvent = {
        type: "approval_required",
        at: ports.now().toISOString(),
        actions: pending.map((p) => ({ callId: p.callId, tool: p.tool, input: preview(p.args) })),
      };
      if (pending.length > 0) opts.emit(event);
      return finish("waiting_approval", pending);
    }
    return finish("completed");
  } catch (err) {
    if (timeout.aborted) return finish("stopped", [], RUN_ERRORS.timeout);
    if (opts.signal?.aborted) return finish("stopped");
    const detail = errorDetail(err);
    return finish("failed", [], { ...RUN_ERRORS.failed, ...(detail ? { detail } : {}) });
  }
}
