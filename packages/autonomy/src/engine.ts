import {
  AppError,
  type AutonomousNode,
  type AutonomyMemory,
  type BotDefinition,
  type BotMessagePayload,
  type Json,
  type SearchCitations,
  type Variable,
} from "@wakeel/contracts";
import {
  type AutonomyKnowledge,
  type AutoSearchTrace,
  runAutoSearch,
  searchableMessage,
} from "./knowledge/auto-search";
import { buildPrompt } from "./prompt/build";
import { describeMessage, type TranscriptMessage } from "./prompt/transcript";
import { afterRun, feedbackFor } from "./protocol/outcome";
import { contextFromNode, protocolV1 } from "./protocol/protocol-v1";
import type { AutonomyProtocol, FinishReason, ResolvedExit } from "./protocol/types";
import { effortFor, fastModelAllowed } from "./reasoning";
import { mapCitations } from "./tools/citations";
import { resumedFeedback, type ToolResolution } from "./tools/feedback";
import type { PendingToolCall } from "./tools/suspension";

/**
 * The Autonomous Node's iteration (architecture §6.3, task 6.5). The engine calls `step` once per
 * iteration, each in its own step transaction; `next` asks for another. One call: build the prompt,
 * stream the model's reply through the protocol, run the code block if there is one, check every
 * variable write against the node's access list and the variable's type, and resolve the exit.
 * Anything wrong is fed back to the model on the next iteration; nothing invalid is applied.
 *
 * This package depends only on contracts (CLAUDE.md §4), so the ports below mirror the engine's
 * `AutonomyPort` structurally; the worker passes this object to the engine as is.
 */

export type ScopeName = "bot" | "user" | "conversation" | "workflow" | "event" | "env" | "turn";
export type Scopes = { readonly [K in ScopeName]?: Json };

export interface AutonomyStepInput {
  retrievalCitations?: SearchCitations;
  node: AutonomousNode;
  location: { workflowId: string; nodeId: string };
  memory: AutonomyMemory | undefined;
  resume?: { kind: "message"; event: Json } | { kind: "tool_result"; toolCallId: string; event: Json };
  scopes: Scopes;
  turnId: string;
  stepSeq: number;
  idempotencyKey: string;
  deadline: number;
}

export interface VariableWrite {
  scope: "user" | "conversation" | "workflow";
  variableId: string;
  value: Json;
}

export type AutonomyOutcome =
  | { type: "next" }
  | { type: "goto"; port: string }
  | { type: "wait"; wait: { kind: "listen"; nodeId: string; since: string } }
  | {
      type: "wait";
      wait: { kind: "tool"; nodeId: string; toolId: string; toolCallId: string; reason?: string; since: string };
    }
  | {
      type: "call";
      workflowId: string;
      inputs: Record<string, Json>;
      outputs: Record<string, string>;
      toolCallId: string;
    }
  | { type: "handoff"; reason: string; summary: string; variables: Record<string, Json> };

export interface AutonomyStepResult {
  retrievalCitations?: SearchCitations;
  outcome: AutonomyOutcome;
  messages?: BotMessagePayload[];
  writes?: VariableWrite[];
  logs?: { level: "debug" | "info" | "warn" | "error"; message: string; data?: Json }[];
  turn?: Record<string, Json>;
  /** The exit's name and data, shown downstream as `event.exit`. */
  exit?: { name: string; data: Json };
  memory: AutonomyMemory;
  /** What happened in this iteration, for the trace (task 6.9). */
  iteration?: IterationTrace;
}

/** One tool call from the run block, as the worker saw it (architecture §6.5 "records a span"). */
export interface ToolCallTrace {
  name: string;
  toolId?: string;
  toolType: "code" | "kb_search" | "table" | "workflow";
  sideEffects: boolean;
  input: Json;
  output?: Json;
  /** The error the model's code received, or that the call suspended the block. */
  error?: string;
  startedAt: string;
  durationMs: number;
}

/** The model call of one iteration. `prompt` is what was sent; usage is the provider's count. */
export interface LlmCallTrace {
  model: string;
  provider?: string;
  usage?: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
  costMicroUsd?: number;
  ttftMs?: number;
  /** ADR-058: the effort asked for and sent, and how many output tokens were hidden reasoning. */
  reasoning?: { requested: string; sent: string | null };
  reasoningTokens?: number;
  finishReason: string;
  prompt: Json;
  startedAt: string;
  durationMs: number;
}

/** One iteration for the trace (04-contracts/trace.ts `autonomy.iteration`, task 6.9). */
export interface IterationTrace {
  index: number;
  status: "exit" | "run_result" | "run_error" | "protocol_error" | "exit_invalid" | "suspended" | "recovered";
  exit?: string;
  /** The model's raw reply. */
  response: string;
  /** The `:::run` body. */
  code?: string;
  /** The run block's value, the error fed back, or the call that suspended it. */
  result?: Json;
  llm: LlmCallTrace;
  tools: ToolCallTrace[];
  /** The automatic search that ran before this iteration (ADR-055). */
  autoSearch?: AutoSearchTrace;
}

/** The model, already resolved for this node and workspace by the worker (llm client `stream`). */
export interface AutonomyModel {
  stream(request: {
    system: string;
    messages: { role: "user" | "assistant"; content: string }[];
    stop: string[];
    temperature: number;
    /** The node's reasoning effort (ADR-058); absent leaves the provider's default. */
    reasoning?: "none" | "low" | "medium" | "high";
    /** A `provider:model` for this call instead of the node's (ADR-068 `fastModel`). */
    model?: string;
    purpose: "autonomy";
  }): {
    textStream: AsyncIterable<string>;
    result: Promise<{
      text: string;
      finishReason: string;
      /** The model that answered (a fallback, perhaps) and what it cost, for the trace. */
      model?: string;
      provider?: string;
      usage?: { inputTokens: number; cachedInputTokens?: number; outputTokens: number; reasoningTokens?: number };
      costMicroUsd?: number;
      ttftMs?: number;
      /** The effort asked for and the one the model was sent (ADR-058). */
      reasoning?: { requested: string; sent: string | null };
    }>;
  };
}

export type RunOutcome =
  | {
      ok: true;
      retrievalCitations?: SearchCitations;
      /** The block ran `return`. */
      returned: boolean;
      value?: Json;
      /** Writes by scope (`conversation`, `user`, `workflow`, `turn`, `memo`), by top-level name. */
      patches: Record<string, { set?: Record<string, Json>; unset?: string[] }>;
      logs?: { level: "debug" | "info" | "warn" | "error"; message: string }[];
      tools?: ToolCallTrace[];
    }
  | {
      ok: false;
      retrievalCitations?: SearchCitations;
      error: { message: string; line?: number };
      tools?: ToolCallTrace[];
    }
  /** A tool call ended the block at the call site (ADR-035): nothing after it ran, no patch exists. */
  | {
      ok: false;
      retrievalCitations?: SearchCitations;
      suspended: PendingToolCall & { reason?: string };
      logs?: { level: "debug" | "info" | "warn" | "error"; message: string }[];
      tools?: ToolCallTrace[];
    };

/**
 * Runs the model's `:::run` block in the sandbox with the node's tools bridged (task 6.6, ADR-032).
 * `scopes` includes `memo`; the run's `memo` patch comes back like any other scope's.
 */
export interface AutonomyCode {
  run(request: {
    node: AutonomousNode;
    retrievalCitations?: SearchCitations;
    source: string;
    scopes: Record<string, Json>;
    idempotencyKey: string;
    deadline: number;
  }): Promise<RunOutcome>;
}

/** What the worker loads for each iteration. */
export interface AutonomyContext {
  definition: BotDefinition;
  bot: Record<string, Json>;
  env: Record<string, Json>;
  transcript: readonly TranscriptMessage[];
  summary?: string;
  now: string;
}

export interface AutonomyDeps {
  model(input: AutonomyStepInput): AutonomyModel;
  code: AutonomyCode;
  context(input: AutonomyStepInput): Promise<AutonomyContext>;
  protocol?: AutonomyProtocol;
  /** The turn's knowledge search and the utility model, for `autoSearch` (ADR-055). */
  knowledge?: AutonomyKnowledge;
  /** Milliseconds since the epoch, for the trace's timings. Tests pass a fake clock. */
  now?(): number;
  /**
   * The text message the model is writing, each time it grows (ADR-062). `key` is
   * `<turnId>:<iteration>:<index>`; `text` is the whole message so far, citation tokens removed.
   * For display only: the validated message still comes back in the step result.
   */
  partial?(p: { key: string; index: number; text: string; image?: { url: string; alt?: string } }): void;
  /**
   * What the node is doing, for the client's waiting words (ADR-067): `thinking` as each model call
   * starts, `looking_up` before a search or code that calls tools. Best-effort and for display only.
   */
  activity?(activity: "thinking" | "looking_up"): void;
}

/** Code that calls one of the node's tools; plain variable writes are not "looking up". */
const CALLS_TOOLS = /\btools\s*\./;

/** Citation tokens, and a token still being written at the end, never reach the user (§6.5). */
const CITATION_TOKEN = /\s*\[\[c\d+\]\]/g;
const OPEN_CITATION = /\s*\[(?:\[(?:c\d*(?:\])?)?)?$/;

/**
 * The tool results of earlier iterations of the same turn kept in the model's view (ADR-063), about
 * three full results. Without them the model saw only its last result and searched the same things
 * again (the Engosoft pilot: Revit, AutoCAD, Revit … until the turn timed out).
 */
export const TURN_RESULTS_MAX_CHARS = 36_000;

/** The newest earlier results that fit beside this iteration's feedback, oldest first. */
function carried(earlier: AutonomyMemory["feedback"], now: AutonomyMemory["feedback"]): AutonomyMemory["feedback"] {
  let room = TURN_RESULTS_MAX_CHARS - now.reduce((n, f) => n + f.text.length, 0);
  const kept: AutonomyMemory["feedback"] = [];
  for (const item of [...earlier].reverse()) {
    if (item.text.length > room) break;
    room -= item.text.length;
    kept.unshift(item);
  }
  return kept;
}

/** Feedback text is trimmed to this many characters: enough to act on, cheap to send again. */
export const FEEDBACK_MAX_CHARS = 4_000;
/**
 * The budget for a run block's returned value (architecture §6.3 "truncated to budget"). It is larger
 * than other feedback because it carries knowledge passages: five full-size Arabic chunks are about
 * 6,500 characters, and a cut at 4,000 sent the model three of them and half of a fourth.
 */
export const RUN_RESULT_MAX_CHARS = 12_000;
/** `memo` stays small: it is resent on every iteration. */
export const MEMO_MAX_BYTES = 16 * 1024;

export function createAutonomy(deps: AutonomyDeps): { step(input: AutonomyStepInput): Promise<AutonomyStepResult> } {
  const protocol = deps.protocol ?? protocolV1;
  const now = deps.now ?? Date.now;
  return {
    async step(input) {
      const { node } = input;
      const memory: AutonomyMemory = structuredClone(
        input.memory ?? { iteration: 0, memo: {}, feedback: [] },
      ) as AutonomyMemory;
      // A user's reply after `listen`, or a submitted tool result, starts the node's next turn with a
      // fresh iteration budget (ADR-035 §5).
      if (input.resume?.kind === "message") {
        memory.iteration = 0;
        // A new question starts from the transcript, not from the last turn's tool results.
        memory.feedback = [];
      }
      resumeTool(memory, input.resume);
      // A fresh visit: the engine resets the budget on entry and keeps only memo, so a node entered
      // again is recognised by its empty budget, not by having no memory at all.
      const freshVisit = input.resume === undefined && memory.iteration === 0 && memory.feedback.length === 0;
      if (memory.iteration >= node.maxIterations)
        throw new AppError("autonomy_loop_exceeded", { node: node.name, limit: node.maxIterations });
      memory.iteration += 1;

      const ctx = await deps.context(input);
      const access = accessible(node, ctx.definition, input.location.workflowId);

      // ADR-055: a user message that starts the node's turn (a reply after listen, or the message
      // that entered the node) is searched once, before the first iteration. Later iterations of the
      // turn reuse the result from memory; tool results and triggers never search.
      let retrievalCitations = input.retrievalCitations;
      const searchWarnings: string[] = [];
      let autoSearch: AutoSearchTrace | undefined;
      const startsTurn = input.resume?.kind === "message" || freshVisit;
      const asked =
        startsTurn && node.autoSearch
          ? searchableMessage(input.resume?.kind === "message" ? input.resume.event : input.scopes.event)
          : undefined;
      if (asked !== undefined) {
        deps.activity?.("looking_up");
        const found = await runAutoSearch(
          {
            node,
            message: asked,
            transcript: ctx.transcript,
            ...(ctx.summary ? { summary: ctx.summary } : {}),
            turnId: input.turnId,
            ...(retrievalCitations ? { citations: retrievalCitations } : {}),
            maxChars: RUN_RESULT_MAX_CHARS,
          },
          deps.knowledge,
        );
        memory.knowledge = found.knowledge;
        retrievalCitations = found.citations ?? retrievalCitations;
        autoSearch = found.trace;
        searchWarnings.push(...found.warnings);
      }
      const knowledge = memory.knowledge?.turnId === input.turnId ? memory.knowledge : undefined;
      const prompt = buildPrompt({
        node,
        definition: ctx.definition,
        bot: ctx.bot,
        env: ctx.env,
        variables: [
          ...access.map((a) => ({
            path: `${a.scope}.${a.variable.name}`,
            mode: a.mode,
            value: currentValue(input.scopes, a),
          })),
          { path: "memo", mode: "write" as const, value: memory.memo as Json },
        ],
        transcript: ctx.transcript,
        ...(ctx.summary ? { summary: ctx.summary } : {}),
        feedback: memory.feedback,
        iteration: memory.iteration,
        now: ctx.now,
        ...(knowledge ? { knowledge } : {}),
      });
      // Data the model was answering from; kept if this reply is rejected (ADR-063).
      const answering = memory.feedback.filter((f) => f.kind === "run_result" || f.kind === "tool_resumed");
      memory.feedback = [];
      // ADR-065: with `auto`, think only where this reply needs judgement.
      const inbound = ctx.transcript.filter((m) => m.direction === "in");
      const signals = {
        afterData: answering.length > 0,
        inboundCount: inbound.length,
        latest: inbound.length > 0 ? describeMessage((inbound.at(-1) as TranscriptMessage).payload) : "",
      };
      const effort = effortFor(node.reasoning, signals);

      // ADR-068: the turn's first call, when it needs no judgement, may go to a faster model. Any call
      // that composes from data, retries a rejected reply or needs judgement stays on the node's model,
      // so the fast model never writes a fact it was given.
      const fastModel =
        node.reasoning === "auto" &&
        node.fastModel &&
        effort === "none" &&
        memory.iteration === 1 &&
        fastModelAllowed(signals)
          ? node.fastModel
          : undefined;

      const llmStarted = now();
      deps.activity?.("thinking");
      const handle = deps.model(input).stream({
        system: prompt.system,
        messages: prompt.messages,
        stop: [...protocol.stopSequences],
        temperature: node.temperature,
        ...(effort ? { reasoning: effort } : {}),
        ...(fastModel ? { model: fastModel } : {}),
        purpose: "autonomy",
      });
      const reader = protocol.createReader(contextFromNode(node));
      let response = "";
      let lastPartial = "";
      let said = 0;
      for await (const chunk of handle.textStream) {
        response += chunk;
        const events = reader.push(chunk);
        if (!deps.partial) continue;
        // ADR-070: a picture goes out as soon as its message is complete, so the page loads it while
        // the rest of the reply is written instead of after the step ends.
        for (const event of events) {
          if (event.type !== "say") continue;
          const index = said++;
          if (event.message.type !== "image") continue;
          const { url, alt, caption } = event.message;
          deps.partial({
            key: `${input.turnId}:${memory.iteration}:${index}`,
            index,
            text: (caption ?? "").replace(CITATION_TOKEN, "").replace(OPEN_CITATION, ""),
            image: { url, ...(alt ? { alt } : {}) },
          });
        }
        const p = reader.partial();
        if (!p) continue;
        const text = p.text.replace(CITATION_TOKEN, "").replace(OPEN_CITATION, "");
        const key = `${input.turnId}:${memory.iteration}:${p.index}`;
        if (text === "" || `${key}\n${text}` === lastPartial) continue;
        lastPartial = `${key}\n${text}`;
        deps.partial({ key, index: p.index, text });
      }
      const answered = await handle.result;
      const { finishReason } = answered;
      const { result } = reader.end(asFinishReason(finishReason));
      const trace: IterationTrace = {
        index: memory.iteration,
        status: result.recovered ? "recovered" : "run_result",
        response,
        llm: {
          model: answered.model ?? node.model ?? "",
          ...(answered.provider ? { provider: answered.provider } : {}),
          ...(answered.usage
            ? {
                usage: {
                  inputTokens: answered.usage.inputTokens,
                  cachedInputTokens: answered.usage.cachedInputTokens ?? 0,
                  outputTokens: answered.usage.outputTokens,
                },
              }
            : {}),
          ...(answered.costMicroUsd !== undefined ? { costMicroUsd: answered.costMicroUsd } : {}),
          ...(answered.ttftMs !== undefined ? { ttftMs: answered.ttftMs } : {}),
          ...(answered.reasoning ? { reasoning: answered.reasoning } : {}),
          ...(answered.usage?.reasoningTokens ? { reasoningTokens: answered.usage.reasoningTokens } : {}),
          finishReason,
          prompt: {
            system: prompt.system,
            messages: prompt.messages.map((m) => ({ role: m.role, content: m.content })),
          },
          startedAt: new Date(llmStarted).toISOString(),
          durationMs: Math.max(0, now() - llmStarted),
        },
        tools: [],
        ...(autoSearch ? { autoSearch } : {}),
      };
      // Citation tokens never reach the user (§6.5); only tokens registered this turn map to sources.
      // A text that was nothing but tokens is dropped rather than sent empty.
      const messages = result.messages
        .map((m) =>
          m.type === "text"
            ? {
                ...m,
                text: m.text.replace(/\s*\[\[(c\d+)\]\]/g, (marker, token: string) =>
                  retrievalCitations?.sources[token] ? marker : "",
                ),
              }
            : m,
        )
        .filter((m) => m.type !== "text" || mapCitations(m.text, retrievalCitations?.sources ?? {}).text.trim() !== "");
      const logs: NonNullable<AutonomyStepResult["logs"]> = [];
      if (result.recovered)
        logs.push({
          level: "warn",
          message: "protocol_recovered: the reply's text had no :::say line and was sent as text",
        });
      for (const message of searchWarnings) logs.push({ level: "warn", message });

      const iterate = (extra: Partial<AutonomyStepResult> = {}): AutonomyStepResult => {
        // The data this turn has gathered stays in view, newest last, within a budget (ADR-063).
        memory.feedback = [...carried(answering, memory.feedback), ...memory.feedback];
        return iterated(extra);
      };
      const iterated = (extra: Partial<AutonomyStepResult>): AutonomyStepResult => ({
        outcome: { type: "next" },
        ...(messages.length > 0 ? { messages } : {}),
        ...(logs.length > 0 ? { logs } : {}),
        ...extra,
        memory,
        ...(retrievalCitations ? { retrievalCitations } : {}),
        iteration: trace,
      });

      const issue = feedbackFor(result);
      if (issue) {
        // Without the tool result it was answering, the model calls the same tool again (ADR-063).
        memory.feedback.push(issue);
        trace.status = issue.kind === "exit_invalid" ? "exit_invalid" : "protocol_error";
        trace.result = issue.text;
        return iterate();
      }

      let writes: VariableWrite[] = [];
      let turn: Record<string, Json> | undefined;
      if (result.run) {
        trace.code = result.run.code;
        if (CALLS_TOOLS.test(result.run.code)) deps.activity?.("looking_up");
        const run = await deps.code.run({
          node,
          ...(retrievalCitations ? { retrievalCitations } : {}),
          source: result.run.code,
          scopes: { ...(input.scopes as Record<string, Json>), memo: memory.memo as Json },
          idempotencyKey: `${input.idempotencyKey}:run`,
          deadline: input.deadline,
        });
        retrievalCitations = run.retrievalCitations ?? retrievalCitations;
        trace.tools = run.tools ?? [];
        if (!run.ok && "suspended" in run) {
          for (const l of run.logs ?? []) logs.push(l);
          trace.status = "suspended";
          trace.result = { tool: run.suspended.name, toolCallId: run.suspended.toolCallId };
          return suspend(run.suspended);
        }
        if (!run.ok) {
          trace.status = "run_error";
          trace.result = { message: run.error.message, ...(run.error.line ? { line: run.error.line } : {}) };
          memory.feedback.push({
            kind: "run_error",
            text: `Your code failed${run.error.line ? ` on line ${run.error.line}` : ""}: ${run.error.message}. Nothing it changed was kept.`,
          });
          return iterate();
        }
        for (const l of run.logs ?? []) logs.push(l);
        const applied = applyPatches(run.patches, access, memory, input.scopes);
        writes = applied.writes;
        turn = applied.turn;
        if (applied.rejected.length > 0)
          memory.feedback.push({ kind: "write_rejected", text: applied.rejected.join("\n") });
        const next = afterRun(result, { returned: run.returned });
        if (run.returned) trace.result = run.value ?? null;
        if (next.action === "iterate") {
          if (run.returned) memory.feedback.push({ kind: "run_result", text: fitResult(run.value ?? null) });
          return iterate({ ...(writes.length > 0 ? { writes } : {}), ...(turn ? { turn } : {}) });
        }
        return leave(next.exit);
      }
      if (result.exit) return leave(result.exit);
      // A reply with messages and neither code nor an exit: the protocol accepted it, so iterate.
      return iterate();

      /** The call is kept pending until its result arrives (§6.3); the budget carries on. */
      function suspend(pending: PendingToolCall & { reason?: string }): AutonomyStepResult {
        memory.pendingTool = {
          toolId: pending.toolId,
          toolCallId: pending.toolCallId,
          name: pending.name,
          input: pending.input,
        };
        logs.push({ level: "info", message: `${pending.name} ended the run block; waiting for its result` });
        const outcome: AutonomyOutcome = pending.workflowId
          ? {
              type: "call",
              workflowId: pending.workflowId,
              inputs: (pending.input ?? {}) as Record<string, Json>,
              outputs: {},
              toolCallId: pending.toolCallId,
            }
          : {
              type: "wait",
              wait: {
                kind: "tool",
                nodeId: node.id,
                toolId: pending.toolId,
                toolCallId: pending.toolCallId,
                ...(pending.reason ? { reason: pending.reason } : {}),
                since: ctx.now,
              },
            };
        return {
          outcome,
          ...(messages.length > 0 ? { messages } : {}),
          ...(logs.length > 0 ? { logs } : {}),
          memory,
          ...(retrievalCitations ? { retrievalCitations } : {}),
          iteration: trace,
        };
      }

      function leave(exit: ResolvedExit): AutonomyStepResult {
        // Leaving the node ends its turn: the next visit starts with a fresh budget.
        memory.iteration = 0;
        if (trace.status !== "recovered") trace.status = "exit";
        trace.exit = exit.kind === "exit" ? exit.name : exit.kind;
        const shared = {
          ...(messages.length > 0 ? { messages } : {}),
          ...(writes.length > 0 ? { writes } : {}),
          ...(turn ? { turn } : {}),
          ...(logs.length > 0 ? { logs } : {}),
          memory,
          ...(retrievalCitations ? { retrievalCitations } : {}),
          iteration: trace,
        };
        switch (exit.kind) {
          case "listen":
            return { ...shared, outcome: { type: "wait", wait: { kind: "listen", nodeId: node.id, since: ctx.now } } };
          case "handoff":
            return {
              ...shared,
              outcome: { type: "handoff", reason: exit.reason ?? "", summary: exit.summary ?? "", variables: {} },
            };
          case "exit":
            return {
              ...shared,
              outcome: { type: "goto", port: `exit:${exit.exitId}` },
              exit: { name: exit.name, data: exit.data },
            };
        }
      }
    },
  };
}

/**
 * Turns a finished suspended call into feedback (§6.3, ADR-035 §4): the outputs the engine recorded
 * when the called workflow returned, or a result submitted for the pending call. A result for any
 * other call is ignored.
 */
function resumeTool(memory: AutonomyMemory, resume: AutonomyStepInput["resume"]): void {
  const pending = memory.pendingTool;
  if (!pending) return;
  if (resume?.kind === "tool_result") {
    if (resume.toolCallId !== pending.toolCallId) return;
    const payload = field(resume.event, "payload");
    const error = field(payload, "error");
    const resolution: ToolResolution =
      error !== undefined
        ? { error: String(field(error, "message") ?? "the tool reported an error") }
        : { result: field(payload, "result") ?? null };
    memory.feedback.push({ kind: "tool_resumed", text: resumedFeedback(pending, resolution) });
    memory.iteration = 0;
    delete memory.pendingTool;
    return;
  }
  for (const item of memory.feedback) {
    if (item.kind !== "tool_resumed") continue;
    let recorded: unknown;
    try {
      recorded = JSON.parse(item.text);
    } catch {
      continue;
    }
    if (field(recorded as Json, "toolCallId") !== pending.toolCallId) continue;
    const outputs = (field(recorded as Json, "outputs") ?? {}) as Record<string, Json>;
    item.text = resumedFeedback(pending, { outputs });
    delete memory.pendingTool;
  }
}

function field(value: Json | undefined, key: string): Json | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, Json>)[key] : undefined;
}

interface Access {
  variable: Variable;
  scope: "user" | "conversation" | "workflow";
  mode: "read" | "write";
}

/** The variables the node lists, resolved to their declarations (manifest or the current workflow). */
function accessible(node: AutonomousNode, definition: BotDefinition, workflowId: string): Access[] {
  const workflowVars = definition.workflows.find((w) => w.id === workflowId)?.variables ?? [];
  return node.variableAccess.flatMap((a) => {
    const global = definition.manifest.variables.find((v) => v.id === a.variableId);
    if (global && global.scope !== "bot") return [{ variable: global, scope: global.scope, mode: a.mode }];
    const local = workflowVars.find((v) => v.id === a.variableId);
    return local ? [{ variable: local, scope: "workflow" as const, mode: a.mode }] : [];
  });
}

function currentValue(scopes: Scopes, a: Access): Json | undefined {
  const scope = scopes[a.scope];
  return scope && typeof scope === "object" && !Array.isArray(scope)
    ? (scope as Record<string, Json>)[a.variable.name]
    : undefined;
}

/**
 * Checks the run block's writes (architecture §6.3): a variable must be listed with `write` access
 * and the value must fit its type. Accepted ones become writes; the rest are explained to the model.
 * `turn` and `memo` are the node's own scratch space.
 */
function applyPatches(
  patches: Record<string, { set?: Record<string, Json>; unset?: string[] }>,
  access: Access[],
  memory: AutonomyMemory,
  scopes: Scopes,
): { writes: VariableWrite[]; turn?: Record<string, Json>; rejected: string[] } {
  const writes: VariableWrite[] = [];
  const rejected: string[] = [];
  let turn: Record<string, Json> | undefined;
  for (const [scope, patch] of Object.entries(patches)) {
    if (scope === "memo") {
      const memo = { ...(memory.memo as Record<string, Json>), ...(patch.set ?? {}) };
      for (const k of patch.unset ?? []) delete memo[k];
      if (new TextEncoder().encode(JSON.stringify(memo)).length > MEMO_MAX_BYTES)
        rejected.push(`memo was not changed: it would be over ${MEMO_MAX_BYTES / 1024} KB.`);
      else memory.memo = memo;
      continue;
    }
    if (scope === "turn") {
      const current = (scopes.turn ?? {}) as Record<string, Json>;
      turn = { ...current, ...(patch.set ?? {}) };
      for (const k of patch.unset ?? []) delete turn[k];
      continue;
    }
    const entries: [string, Json][] = [
      ...Object.entries(patch.set ?? {}),
      ...(patch.unset ?? []).map((k): [string, Json] => [k, null]),
    ];
    for (const [name, value] of entries) {
      const path = `${scope}.${name}`;
      const a = access.find((x) => x.scope === scope && x.variable.name === name);
      if (!a) {
        rejected.push(`${path} was not changed: this node has no access to it.`);
        continue;
      }
      if (a.mode !== "write") {
        rejected.push(`${path} was not changed: it is read only here.`);
        continue;
      }
      if (value !== null && !fits(value, a.variable)) {
        rejected.push(`${path} was not changed: it must be ${describeType(a.variable)}, not ${describeValue(value)}.`);
        continue;
      }
      writes.push({ scope: a.scope, variableId: a.variable.id, value });
    }
  }
  return { writes, ...(turn ? { turn } : {}), rejected };
}

function fits(value: Json, v: Variable): boolean {
  switch (v.type) {
    case "string":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return typeof value === "string" && !Number.isNaN(Date.parse(value));
    case "enum":
      return typeof value === "string" && (v.enumValues ?? []).includes(value);
    case "object":
      return typeof value === "object" && value !== null && !Array.isArray(value);
    case "array":
      return Array.isArray(value);
    case "any":
      return true;
  }
}

function describeType(v: Variable): string {
  return v.type === "enum" ? `one of ${(v.enumValues ?? []).map((e) => JSON.stringify(e)).join(", ")}` : `a ${v.type}`;
}

function describeValue(value: Json): string {
  if (Array.isArray(value)) return "an array";
  if (value === null) return "null";
  return typeof value === "object" ? "an object" : `${typeof value} ${trim(JSON.stringify(value), 60)}`;
}

const trim = (text: string, max = FEEDBACK_MAX_CHARS) => (text.length > max ? `${text.slice(0, max)}… (cut)` : text);

/**
 * A returned value as feedback, within RUN_RESULT_MAX_CHARS. A list over the budget keeps its leading
 * items whole (search results come best first) and says how many it left out, so the model never
 * reads half a passage as if it were the whole one. Anything else over the budget is cut.
 */
export function fitResult(value: Json, max = RUN_RESULT_MAX_CHARS): string {
  const json = JSON.stringify(value);
  if (json.length <= max) return json;
  if (!Array.isArray(value))
    return (value !== null && typeof value === "object" && shrinkLists(value, max)) || trim(json, max);
  const kept: Json[] = [];
  let size = 2;
  for (const item of value) {
    const cost = JSON.stringify(item).length + (kept.length > 0 ? 1 : 0);
    if (size + cost > max) break;
    kept.push(item);
    size += cost;
  }
  return `${JSON.stringify(kept)}\n${value.length - kept.length} of ${value.length} items were left out: the result is over the size limit. Return fewer or shorter items to see them.`;
}

/** Lists this deep in a result are shortened; deeper ones are rare and are cut with their parent. */
const LIST_DEPTH = 3;

/**
 * An object over the budget whose size is in its lists (a dashboard read: `{ summary, rows: [...] }`).
 * Lists are shortened from the end, largest first, until the whole fits; every other field stays.
 * The note names each shortened list with "k of n items shown", so the model knows it saw part of
 * the data and how much. `undefined` when shortening lists cannot make it fit.
 */
function shrinkLists(value: { [key: string]: Json } | Json[], max: number): string | undefined {
  const copy = structuredClone(value) as { [key: string]: Json };
  const lists: { path: string; list: Json[]; total: number }[] = [];
  const walk = (node: Json, path: string, depth: number) => {
    if (depth > LIST_DEPTH || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      if (path) lists.push({ path, list: node, total: node.length });
      return;
    }
    for (const [key, child] of Object.entries(node)) walk(child, path ? `${path}.${key}` : key, depth + 1);
  };
  walk(copy, "", 0);
  if (lists.length === 0) return undefined;
  // Room for the note, so the text with it stays near the budget.
  const budget = max - 300;
  const size = () => JSON.stringify(copy).length;
  let current = size();
  while (current > budget) {
    let largest: (typeof lists)[number] | undefined;
    let largestSize = 0;
    for (const l of lists) {
      if (l.list.length === 0) continue;
      const s = JSON.stringify(l.list).length;
      if (s > largestSize) {
        largest = l;
        largestSize = s;
      }
    }
    if (!largest) return undefined;
    // Drop about as many items as the overflow needs, at least one.
    const per = largestSize / largest.list.length;
    largest.list.splice(Math.max(0, largest.list.length - Math.max(1, Math.ceil((current - budget) / per))));
    current = size();
  }
  const shortened = lists.filter((l) => l.list.length < l.total);
  const counts = shortened.map((l) => `${l.path}: ${l.list.length} of ${l.total} items shown`).join("; ");
  return `${JSON.stringify(copy)}\nOver the size limit, so not everything is shown (${counts}; items kept from the start). Return only the fields and items you need to see the rest.`;
}

function asFinishReason(reason: string): FinishReason {
  return reason === "length" || reason === "error" ? reason : "stop";
}
