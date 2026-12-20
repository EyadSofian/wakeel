import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, type BaseMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { AgentLimits, AgentRunEvent, KnowledgeSpec, RunTokens } from "@wakeel/contracts";
import { createMiddleware } from "langchain";
import type { CardLedger } from "./cards";
import { latestContext, userContextBlock, withContext } from "./context";
import type { AgentPorts, KnowledgeHit } from "./ports";
import { asText, errorDetail, HISTORY_MESSAGES, OLD_RESULT_CHARS, preview } from "./text";
import { failure, isFailure, passagesForModel } from "./tools";

/**
 * The runtime's own middleware (ADR-079 §1). LangChain's built-ins cover approval and model
 * fallback; these cover what they do not do our way: live events for the Studio, history trimming
 * that never splits a tool call from its result, knowledge searched before the model, and budgets
 * that stop with a message the user can read in their own language.
 *
 * The agent is compiled for each turn (`compile.ts`), so closure state here lives for one turn.
 */

export type Emit = (event: AgentRunEvent) => void;

const isHuman = (m: BaseMessage) => HumanMessage.isInstance(m);
const isTool = (m: BaseMessage) => ToolMessage.isInstance(m);

function lastHumanIndex(messages: BaseMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) if (isHuman(messages[i] as BaseMessage)) return i;
  return -1;
}

/**
 * The newest messages, starting at a person's message so no tool result loses its call; tool
 * results from before the latest person message are shortened (they were already answered, and
 * resent whole they are most of what every later call pays for).
 */
export function trimHistory(
  messages: BaseMessage[],
  limit = HISTORY_MESSAGES,
  oldChars = OLD_RESULT_CHARS,
): BaseMessage[] {
  let window = messages;
  if (messages.length > limit) {
    let start = messages.length - limit;
    while (start < messages.length && !isHuman(messages[start] as BaseMessage)) start += 1;
    window = start < messages.length ? messages.slice(start) : messages.slice(-1);
    window = keepContext(messages, window);
  }
  const lastHuman = lastHumanIndex(window);
  return window.map((m, i) => {
    if (i >= lastHuman || !isTool(m)) return m;
    const text = asText(m.content);
    if (text.length <= oldChars) return m;
    const t = m as ToolMessage;
    return new ToolMessage({
      tool_call_id: t.tool_call_id,
      name: t.name ?? "tool",
      content: `${text.slice(0, oldChars)}\n…[earlier result shortened: call the tool again if you need more of it]`,
    });
  });
}

/**
 * ADR-107 §1: the user context is sent only when it changes, so the message that carried it can fall
 * out of the window. Then the newest block goes back in front of the window's first person message,
 * for this call only (nothing stored changes).
 */
function keepContext(all: BaseMessage[], window: BaseMessage[]): BaseMessage[] {
  const inWindow = latestContext(window);
  const everywhere = latestContext(all);
  const missing = {
    ...(everywhere.user && !inWindow.user ? { user: everywhere.user } : {}),
    ...(everywhere.message && !inWindow.message ? { message: everywhere.message } : {}),
  };
  const block = userContextBlock(missing);
  const first = window.findIndex(isHuman);
  if (!block || first < 0) return window;
  const copy = [...window];
  copy[first] = new HumanMessage(withContext((window[first] as BaseMessage).text, block));
  return copy;
}

/** What the model reads for a call that never got a result (ADR-128 step 3). */
export const UNANSWERED_CALL =
  "Not run: no one decided on this action before the conversation moved on. Do not assume it happened; ask the user if it is still needed.";

/**
 * Gives every tool call that has no result one, for this model call only (nothing stored changes).
 * A turn paused for an approval and then left (the user wrote again, or no one could approve)
 * keeps a tool call without its result in the thread, and every provider refuses such a history,
 * so without this the conversation fails on every later message.
 */
export function closeUnansweredCalls(messages: BaseMessage[]): BaseMessage[] {
  const answered = new Set(messages.flatMap((m) => (isTool(m) ? [(m as ToolMessage).tool_call_id] : [])));
  if (!messages.some((m) => AIMessage.isInstance(m) && (m.tool_calls ?? []).some((c) => !answered.has(c.id ?? ""))))
    return messages;
  const out: BaseMessage[] = [];
  for (const m of messages) {
    out.push(m);
    if (!AIMessage.isInstance(m)) continue;
    for (const call of m.tool_calls ?? []) {
      if (call.id && !answered.has(call.id))
        out.push(new ToolMessage({ tool_call_id: call.id, name: call.name, content: UNANSWERED_CALL }));
    }
  }
  return out;
}

export function historyMiddleware() {
  return createMiddleware({
    name: "WakeelHistory",
    wrapModelCall: (request, handler) =>
      handler({ ...request, messages: trimHistory(closeUnansweredCalls(request.messages)) }),
  });
}

/** Token counts from a provider response, in our names. */
export function tokensOf(message: AIMessage): RunTokens {
  const u = message.usage_metadata;
  return {
    input: u?.input_tokens ?? 0,
    cachedInput: u?.input_token_details?.cache_read ?? 0,
    output: u?.output_tokens ?? 0,
    reasoning: u?.output_token_details?.reasoning ?? 0,
  };
}

export function addTokens(a: RunTokens, b: RunTokens): RunTokens {
  return {
    input: a.input + b.input,
    cachedInput: a.cachedInput + b.cachedInput,
    output: a.output + b.output,
    reasoning: a.reasoning + b.reasoning,
  };
}

/** Running totals for one turn, shared by the main agent and its sub-agents. */
export interface TurnMeter {
  tokens: RunTokens;
  modelCalls: number;
}

/**
 * Reports every model call and tool call as events, with timings and token counts, so the
 * playground can draw the run live and the worker can write trace spans.
 */
export function instrumentMiddleware(opts: {
  agent: string;
  model: string;
  emit: Emit;
  now: () => Date;
  meter: TurnMeter;
  /**
   * The bound fields a tool fills from the end user (ADR-110 §3). They are not secrets, so the
   * input preview shows them with the model's input, as the service will receive it.
   */
  boundFor?: (tool: string) => Record<string, unknown> | undefined;
  /** The registry id of the model a call actually uses, when a middleware swapped it (ADR-110 §4). */
  modelName?: (model: unknown) => string | undefined;
}) {
  let steps = 0;
  const { agent, emit, now, meter } = opts;
  const models = createMiddleware({
    name: `WakeelModelEvents_${agent}`,
    wrapModelCall: async (request, handler) => {
      steps += 1;
      const stepId = `${agent}:${steps}`;
      const started = now();
      emit({
        type: "step_started",
        at: started.toISOString(),
        stepId,
        agent,
        model: opts.modelName?.(request.model) ?? opts.model,
      });
      try {
        const response = await handler(request);
        const message = response as AIMessage;
        const tokens = AIMessage.isInstance(message)
          ? tokensOf(message)
          : { input: 0, cachedInput: 0, output: 0, reasoning: 0 };
        meter.tokens = addTokens(meter.tokens, tokens);
        meter.modelCalls += 1;
        emit({
          type: "step_finished",
          at: now().toISOString(),
          stepId,
          agent,
          model: opts.model,
          ms: Math.max(0, now().getTime() - started.getTime()),
          tokens,
          toolCalls: AIMessage.isInstance(message) ? (message.tool_calls?.length ?? 0) : 0,
        });
        return response;
      } catch (err) {
        emit({
          type: "step_finished",
          at: now().toISOString(),
          stepId,
          agent,
          model: opts.model,
          ms: Math.max(0, now().getTime() - started.getTime()),
          tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
          toolCalls: 0,
          error: {
            code: "model_call_failed",
            title: "The model did not answer",
            fix: "Try again; if it keeps failing, check the model key in Settings → Models.",
            ...withDetail(err),
          },
        });
        throw err;
      }
    },
  });
  // Tool events wrap every other tool middleware (budget, approval), so a call they refuse is
  // reported too; model events sit next to the model, so a step's time is the model's own.
  const tools = createMiddleware({
    name: `WakeelToolEvents_${agent}`,
    wrapToolCall: async (request, handler) => {
      const callId = request.toolCall.id ?? `${agent}:${request.toolCall.name}`;
      const tool = request.toolCall.name;
      const started = now();
      emit({
        type: "tool_started",
        at: started.toISOString(),
        callId,
        agent,
        tool,
        input: preview({ ...request.toolCall.args, ...opts.boundFor?.(tool) }),
      });
      let result: Awaited<ReturnType<typeof handler>>;
      try {
        result = await handler(request);
      } catch (err) {
        // LangChain rejects input that does not match the tool's schema before our code runs; the
        // model gets the reason without a stack trace, and the call is reported as failed.
        const invalid =
          err instanceof Error && /did not match expected schema|ToolInputParsing/i.test(`${err.name} ${err.message}`);
        result = new ToolMessage({
          tool_call_id: callId,
          name: tool,
          status: "error",
          content: invalid
            ? failure(
                "The input does not match the tool's schema",
                "Call the tool again with every required field, using the documented types.",
              )
            : failure(
                "The tool failed",
                "Try again once with different input, or answer without it and say what is missing.",
              ),
        });
      }
      const text = ToolMessage.isInstance(result) ? asText(result.content) : "";
      const failed = ToolMessage.isInstance(result) && (result.status === "error" || isFailure(text));
      emit({
        type: "tool_finished",
        at: now().toISOString(),
        callId,
        agent,
        tool,
        ms: Math.max(0, now().getTime() - started.getTime()),
        ok: !failed,
        output: preview(text),
        ...(failed ? { error: toolError(text) } : {}),
      });
      return result;
    },
  });
  return { models, tools };
}

function toolError(text: string) {
  try {
    const parsed = JSON.parse(text) as { code?: string; error?: string; fix?: string };
    return {
      code: typeof parsed.code === "string" ? parsed.code.slice(0, 100) : "tool_failed",
      title: String(parsed.error ?? "The tool failed").slice(0, 300),
      fix: String(parsed.fix ?? "").slice(0, 500),
    };
  } catch {
    return { code: "tool_failed", title: text.slice(0, 300) || "The tool failed", fix: "" };
  }
}

/**
 * Searches the knowledge entries marked `autoRetrieve` with the person's message before the first
 * model call of a turn, and shows the passages to every call of that turn next to that message
 * (never in the system prompt: CLAUDE.md §9). Saves the hop where the model would first decide to
 * search. The passages are not stored in the conversation, so history stays small.
 */
export function autoRetrieveMiddleware(opts: {
  knowledge: KnowledgeSpec[];
  ports: AgentPorts;
  agent: string;
  emit: Emit;
  signal: AbortSignal;
  ledger?: CardLedger;
}) {
  const entries = opts.knowledge.filter((k) => k.autoRetrieve);
  let cached: { question: string; block: string } | undefined;
  return createMiddleware({
    name: `WakeelAutoRetrieve_${opts.agent}`,
    wrapModelCall: async (request, handler) => {
      const at = lastHumanIndex(request.messages);
      if (entries.length === 0 || at < 0) return handler(request);
      const human = request.messages[at] as HumanMessage;
      const question = asText(human.content).trim();
      if (!question) return handler(request);
      if (cached?.question !== question) {
        const results = await Promise.all(
          entries.map(async (k) => {
            const started = opts.ports.now();
            let hits: KnowledgeHit[] = [];
            try {
              hits = await opts.ports.knowledge.search({
                kbId: k.kbId,
                query: question,
                topK: k.topK,
                signal: opts.signal,
              });
            } catch {
              // A failed search leaves the tool available to the model; the turn goes on.
            }
            opts.emit({
              type: "retrieval",
              at: opts.ports.now().toISOString(),
              agent: opts.agent,
              knowledge: k.name,
              query: question.slice(0, 2000),
              hits: hits.length,
              ms: Math.max(0, opts.ports.now().getTime() - started.getTime()),
            });
            return hits.map((hit) => ({ hit, cards: k.cards, price: k.cardPrices }));
          }),
        );
        const found = results.flat().sort((a, b) => b.hit.score - a.hit.score);
        const hits = found.map((f) => f.hit);
        const codes = found.map((f) => opts.ledger?.offer([f.hit], f.cards, f.price)[0]);
        cached = { question, block: hits.length > 0 ? passagesForModel(hits, codes) : "" };
      }
      if (!cached.block) return handler(request);
      const messages = [...request.messages];
      messages[at] = new HumanMessage({
        ...(human.id ? { id: human.id } : {}),
        content: `${question}\n\n${cached.block}\nUse these passages if they answer the message; search again if they do not.`,
      });
      return handler({ ...request, messages });
    },
  });
}

/** The stop message in the user's language. */
export function budgetMessage(language: "auto" | "ar" | "en", lastUserText: string): string {
  const arabic = language === "ar" || (language === "auto" && /[؀-ۿ]/.test(lastUserText));
  return arabic
    ? "وصلت للحد الأقصى من الخطوات في الطلب ده قبل ما أكمّل. قولّي أركّز على أنهي جزء وأكمّل منه."
    : "I reached the step limit for this request before finishing. Tell me which part to focus on and I will continue from there.";
}

/**
 * Model and tool call budgets for one turn. Past the model budget the turn ends with an honest
 * message; past the tool budget each further call returns a value saying so, and the model answers
 * with what it has.
 */
export function budgetMiddleware(opts: { limits: AgentLimits; language: "auto" | "ar" | "en"; agent: string }) {
  let modelCalls = 0;
  let toolCalls = 0;
  return createMiddleware({
    name: `WakeelBudget_${opts.agent}`,
    beforeModel: {
      canJumpTo: ["end"],
      hook: (state) => {
        modelCalls += 1;
        if (modelCalls <= opts.limits.modelCalls) return undefined;
        const messages = state.messages as BaseMessage[];
        const at = lastHumanIndex(messages);
        const text = at >= 0 ? asText((messages[at] as BaseMessage).content) : "";
        return { jumpTo: "end", messages: [new AIMessage(budgetMessage(opts.language, text))] };
      },
    },
    wrapToolCall: async (request, handler) => {
      toolCalls += 1;
      if (toolCalls > opts.limits.toolCalls) {
        return new ToolMessage({
          tool_call_id: request.toolCall.id ?? "budget",
          name: request.toolCall.name,
          content: failure("The tool-call budget for this turn is spent", "Answer with what you have."),
        });
      }
      return handler(request);
    },
  });
}

function withDetail(err: unknown): { detail?: string } {
  const detail = errorDetail(err);
  return detail ? { detail } : {};
}

/**
 * ADR-110 §4: the turn's first model call goes to the fast model with no tools bound when the
 * turn's message is only small talk (`isSmallTalk`, decided by the caller). Every later call, and
 * every other turn, uses the agent's model. Without tools the fast model can greet, never look
 * anything up or act, so it cannot state a fact it did not read (ADR-073's lesson).
 */
export function fastModelMiddleware(opts: { model: BaseChatModel }) {
  let used = false;
  return createMiddleware({
    name: "WakeelFastModel",
    wrapModelCall: async (request, handler) => {
      if (used) return handler(request);
      used = true;
      return handler({ ...request, model: opts.model, tools: [] });
    },
  });
}
