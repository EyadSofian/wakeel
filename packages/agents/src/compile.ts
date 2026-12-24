import { HumanMessage } from "@langchain/core/messages";
import { type StructuredToolInterface, tool } from "@langchain/core/tools";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { AGENT_MAIN, type AgentSpec, type SubagentSpec, searchToolName } from "@wakeel/contracts";
import { createAgent, humanInTheLoopMiddleware, modelFallbackMiddleware } from "langchain";
import type { CardLedger } from "./cards";
import {
  autoRetrieveMiddleware,
  budgetMiddleware,
  type Emit,
  fastModelMiddleware,
  historyMiddleware,
  instrumentMiddleware,
  type TurnMeter,
} from "./middleware";
import type { AgentPorts } from "./ports";
import { mainInstructions, promptMessage, subagentInstructions } from "./prompt";
import { preview } from "./text";
import { type CompiledTool, compileTools, expandedNames, failure } from "./tools";

/**
 * Spec → LangGraph agent (ADR-079 §1). The main agent is `createAgent` with the spec's tools,
 * one task tool per sub-agent, and the middleware stack; each sub-agent is its own `createAgent`
 * with only the tools and knowledge the spec gives it, run inside its task tool with a fresh
 * context (it sees the task, not the conversation) and no checkpointer.
 *
 * Compiling is cheap (no model call) and happens once per turn, so a published change applies to
 * the next turn and per-turn counters can live in closures.
 */

export interface CompileOptions {
  spec: AgentSpec;
  ports: AgentPorts;
  checkpointer: BaseCheckpointSaver;
  emit: Emit;
  signal: AbortSignal;
  meter: TurnMeter;
  /** The turn's page cards (ADR-093): every search records what it may show here. */
  ledger?: CardLedger;
  /** The turn's message is only small talk (ADR-110 §4); with `model.fast`, its first call is fast. */
  smallTalk?: boolean;
  /**
   * Who can answer an approval in this conversation (ADR-128 step 3). `person` (the default): the
   * turn pauses and the Studio test chat or the Bridge decides. `none` (a live channel): nobody can,
   * so a tool that needs approval is not run and the conversation is handed to a person instead.
   */
  approver?: Approver;
}

export type Approver = "person" | "none";

export interface CompiledAgent {
  agent: ReturnType<typeof createAgent>;
  /** Tool names that pause for a decision: a person's or the customer's. */
  approvals: Set<string>;
  /** Those of them the customer decides in the conversation (ADR-128 step 2). */
  confirms: Set<string>;
  /** Super-steps allowed for one turn: every model call and tool round with room to spare. */
  recursionLimit: number;
}

async function modelWithFallbacks(spec: AgentSpec, sub: SubagentSpec | undefined, ports: AgentPorts) {
  const choice = sub?.model ?? spec.model;
  const purpose = sub ? "subagent" : "agent";
  const model = await ports.chatModel(choice, purpose);
  const fallbacks = await Promise.all(
    choice.fallbacks.map((id) => ports.chatModel({ ...choice, id, fallbacks: [] }, purpose)),
  );
  return { model, fallbacks, id: choice.id };
}

function subagentTool(
  spec: AgentSpec,
  sub: SubagentSpec,
  tools: Map<string, CompiledTool>,
  opts: CompileOptions,
): StructuredToolInterface {
  const names = [
    ...spec.tools.filter((t) => sub.tools.includes(t.name)).flatMap((t) => expandedNames(t, tools)),
    ...spec.knowledge.filter((k) => sub.knowledge.includes(k.name)).map((k) => searchToolName(k)),
  ];
  const own = names.flatMap((n) => {
    const t = tools.get(n);
    return t ? [t.langchain] : [];
  });
  let built: ReturnType<typeof createAgent> | undefined;
  const build = async () => {
    if (built) return built;
    const { model, fallbacks, id } = await modelWithFallbacks(spec, sub, opts.ports);
    const subEvents = instrumentMiddleware({
      agent: sub.name,
      model: id,
      emit: opts.emit,
      now: () => opts.ports.now(),
      meter: opts.meter,
      boundFor: (name) => tools.get(name)?.bound?.(),
    });
    built = createAgent({
      name: sub.name,
      model,
      tools: own,
      systemPrompt: promptMessage(subagentInstructions(spec, sub), opts.ports.now()),
      middleware: [
        subEvents.tools,
        budgetMiddleware({ limits: spec.limits, language: spec.language, agent: sub.name }),
        historyMiddleware(),
        autoRetrieveMiddleware({
          knowledge: spec.knowledge.filter((k) => sub.knowledge.includes(k.name)),
          ports: opts.ports,
          agent: sub.name,
          emit: opts.emit,
          signal: opts.signal,
          ...(opts.ledger ? { ledger: opts.ledger } : {}),
        }),
        subEvents.models,
        ...(fallbacks.length > 0 ? [modelFallbackMiddleware(...fallbacks)] : []),
      ],
    });
    return built;
  };
  const schema = {
    type: "object",
    properties: {
      task: {
        type: "string",
        minLength: 10,
        maxLength: 8000,
        description: "The complete task, with every detail from the conversation the specialist needs.",
      },
    },
    required: ["task"],
  };
  return tool(
    async (input: { task: string }, runtime) => {
      try {
        const agent = await build();
        const result = await agent.invoke(
          { messages: [new HumanMessage(String(input.task))] },
          {
            signal: runtime.signal ?? opts.signal,
            recursionLimit: spec.limits.modelCalls * 3 + 10,
            // A fresh run: the sub-agent's tokens and steps are reported by its own middleware,
            // not mixed into the main agent's reply stream.
            callbacks: [],
          },
        );
        const last = result.messages.at(-1);
        return last ? last.text || "The specialist returned no answer." : "The specialist returned no answer.";
      } catch {
        return failure(
          `The specialist "${sub.name}" could not finish`,
          "Answer without it, or try once more with a clearer task.",
        );
      }
    },
    { name: sub.name, description: sub.description, schema: schema as never },
  ) as StructuredToolInterface;
}

/**
 * ADR-128 step 3: a tool that needs approval, in a conversation where no one can give it. It keeps
 * the tool's name, description and schema, so the model calls it as before, but it never runs the
 * action: it hands the conversation to a person (once per turn) with what was asked, and tells the
 * model to say so. A turn left waiting for a decision nobody can make is the worse failure.
 */
function withoutApprover(t: CompiledTool, ports: AgentPorts, handedOff: { done: boolean }): CompiledTool {
  const langchain = tool(
    async (input: Record<string, unknown>, runtime: { signal?: AbortSignal }) => {
      if (!handedOff.done) {
        handedOff.done = true;
        await ports.handoff({
          reason: `"${t.name}" needs a person's approval, and no one can approve it in this conversation`.slice(0, 500),
          summary:
            `The agent asked to run "${t.name}" with ${preview(input ?? {})}. It was not run: it needs a person's approval. Check the request, and do it by hand if it is right.`.slice(
              0,
              2000,
            ),
          signal: runtime.signal ?? new AbortController().signal,
        });
      }
      return failure(
        "This action needs a person's approval, which no one can give in this conversation. It was not run, and a person has been asked to take over.",
        "Tell the user in one short sentence, in their language, that a person will follow up on this. Do not retry it and do not keep answering.",
        "approval_unavailable",
      );
    },
    { name: t.langchain.name, description: t.langchain.description, schema: t.langchain.schema as never },
  );
  return { ...t, langchain: langchain as StructuredToolInterface };
}

/** Builds the main agent for one turn. */
export async function compileAgent(opts: CompileOptions): Promise<CompiledAgent> {
  const { spec, ports } = opts;
  const tools = await compileTools(spec, ports, opts.signal, opts.ledger);
  const named = (mode: "always" | "confirm") => {
    const names = new Set(spec.tools.filter((t) => t.approval === mode).flatMap((t) => expandedNames(t, tools)));
    // Declared names too; expandedNames() adds each allowed MCP tool and each CRM action.
    for (const t of spec.tools) if (t.approval === mode && tools.has(t.name)) names.add(t.name);
    return names;
  };
  const byPerson = named("always");
  // ADR-128 step 2: the customer is in every conversation, so their confirmation pauses everywhere.
  const confirms = named("confirm");
  if (opts.approver === "none" && byPerson.size > 0) {
    const handedOff = { done: false };
    for (const n of byPerson) {
      const t = tools.get(n);
      if (t) tools.set(n, withoutApprover(t, ports, handedOff));
    }
    byPerson.clear();
  }
  const approvals = new Set([...byPerson, ...confirms]);
  const { model, fallbacks, id } = await modelWithFallbacks(spec, undefined, ports);
  const fastId = opts.smallTalk ? spec.model.fast : undefined;
  const fast = fastId ? await ports.chatModel({ ...spec.model, id: fastId, fallbacks: [] }, "agent") : undefined;
  const events = instrumentMiddleware({
    agent: AGENT_MAIN,
    model: id,
    emit: opts.emit,
    now: () => ports.now(),
    meter: opts.meter,
    boundFor: (name) => tools.get(name)?.bound?.(),
    ...(fast && fastId ? { modelName: (m: unknown) => (m === fast ? fastId : undefined) } : {}),
  });
  const all = [
    ...[...tools.values()].map((t) => t.langchain),
    ...spec.subagents.map((s) => subagentTool(spec, s, tools, opts)),
  ];
  const agent = createAgent({
    name: AGENT_MAIN,
    model,
    tools: all,
    systemPrompt: promptMessage(mainInstructions(spec), ports.now()),
    checkpointer: opts.checkpointer,
    middleware: [
      events.tools,
      budgetMiddleware({ limits: spec.limits, language: spec.language, agent: AGENT_MAIN }),
      historyMiddleware(),
      // Outside the model events, so the step is reported with the model that answered it.
      ...(fast ? [fastModelMiddleware({ model: fast })] : []),
      autoRetrieveMiddleware({
        knowledge: spec.knowledge,
        ports,
        agent: AGENT_MAIN,
        emit: opts.emit,
        signal: opts.signal,
        ...(opts.ledger ? { ledger: opts.ledger } : {}),
      }),
      events.models,
      ...(fallbacks.length > 0 ? [modelFallbackMiddleware(...fallbacks)] : []),
      ...(approvals.size > 0
        ? [
            humanInTheLoopMiddleware({
              interruptOn: Object.fromEntries(
                [...approvals].map((n) => [n, { allowedDecisions: ["approve", "reject"] }]),
              ),
            }),
          ]
        : []),
    ],
  });
  return { agent, approvals, confirms, recursionLimit: spec.limits.modelCalls * 3 + spec.limits.toolCalls + 10 };
}
