import { HumanMessage } from "@langchain/core/messages";
import { type StructuredToolInterface, tool } from "@langchain/core/tools";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { AGENT_MAIN, type AgentSpec, approvalTools, type SubagentSpec, searchToolName } from "@wakeel/contracts";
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
import { mainPrompt, subagentPrompt } from "./prompt";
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
}

export interface CompiledAgent {
  agent: ReturnType<typeof createAgent>;
  /** Tool names that pause for a person's decision. */
  approvals: Set<string>;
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
      cardFor: (name) => tools.get(name)?.card,
    });
    built = createAgent({
      name: sub.name,
      model,
      tools: own,
      systemPrompt: subagentPrompt(spec, sub, opts.ports.now()),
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

/** Builds the main agent for one turn. */
export async function compileAgent(opts: CompileOptions): Promise<CompiledAgent> {
  const { spec, ports } = opts;
  const tools = await compileTools(spec, ports, opts.signal, opts.ledger);
  const approvals = new Set(spec.tools.filter((t) => t.approval === "always").flatMap((t) => expandedNames(t, tools)));
  // approvalTools() covers declared names; expandedNames() adds each allowed MCP tool.
  for (const n of approvalTools(spec)) if (tools.has(n)) approvals.add(n);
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
    cardFor: (name) => tools.get(name)?.card,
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
    systemPrompt: mainPrompt(spec, ports.now()),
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
  return { agent, approvals, recursionLimit: spec.limits.modelCalls * 3 + spec.limits.toolCalls + 10 };
}
