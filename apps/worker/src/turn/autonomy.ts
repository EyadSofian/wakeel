import type { ToolCodeRunner } from "@wakeel/autonomy";
import {
  type AutonomyCode,
  type AutonomyContext,
  type AutonomyKnowledge,
  type AutonomyStepInput,
  callTool,
  createAutonomy,
  isToolSuspended,
  type PendingToolCall,
  type RunOutcome,
  type ToolCallTrace,
} from "@wakeel/autonomy";
import {
  AppError,
  type AutonomousNode,
  type BotDefinition,
  type Json,
  type SearchCitations,
  type Tool,
} from "@wakeel/contracts";
import { type Database, getWorkspace, insertUsageEvent, recentTranscript } from "@wakeel/db";
import type { AiPort, AutonomyPort, CodePort, KnowledgePort, TablePort } from "@wakeel/engine";
import { type LlmClient, registry } from "@wakeel/llm";
import type { AutonomyRunPort, BuilderTool } from "@wakeel/sandbox-client";
import type { Logger } from "@wakeel/telemetry";
import { createDeltaPublisher, type DeltaPublisher } from "./deltas";
import { modelId } from "./handoff-summary";

/**
 * The worker side of the Autonomous Node (task 6.6, ADR-032): the model resolved for the node, the
 * workspace's own provider key (BYOK), one usage event per call, the transcript, and the `:::run`
 * block in the sandbox with the node's tools answered here. The loop itself is `@wakeel/autonomy`.
 */

/** How many recent messages the prompt builder may window over (ADR-031 §2 trims them by tokens). */
const TRANSCRIPT_MESSAGES = 60;
/** A run block may not outlast the turn, nor the sandbox's own ceiling. */
const RUN_MAX_MS = 30_000;
const RUN_MEMORY_MB = 64;
/**
 * The automatic search's query rewrite answers in one line, but reasoning models spend output tokens
 * on reasoning first; a cap sized for the line alone would leave them nothing to answer with.
 */
const REWRITE_MAX_OUTPUT_TOKENS = 4_096;

export interface AutonomyTurn {
  workspaceId: string;
  conversationId: string;
  botId: string;
  turnId: string;
  mode: "live" | "emulator" | "eval";
  definition: BotDefinition;
  /** The rolling summary in the conversation's state, if any. */
  summary?: string;
  env: Record<string, Json>;
  replay?: { allowSideEffects: boolean };
}

export interface AutonomyWiring {
  tables?: TablePort;
  knowledge?: KnowledgePort;
  db: Database;
  llm: LlmClient;
  /** Runs the model's code (`kind: "autonomy_run"`). */
  runPort: AutonomyRunPort;
  logger: Logger;
  now?: () => number;
  /** Redis publish, for the partial reply text (ADR-062). Without it nothing streams. */
  publish?: (channel: string, message: string) => Promise<void>;
}

/**
 * The model for a node (architecture §7): the node's own, then the bot's default, then the
 * workspace's. A model reference is `provider:id`; the registry knows models by id.
 */
export function resolveModel(
  node: AutonomousNode,
  definition: BotDefinition,
  workspaceDefault: string | undefined,
): string {
  const ref = node.model ?? definition.manifest.settings.models.default ?? workspaceDefault;
  if (!ref) throw new AppError("model_not_configured", {});
  const colon = ref.indexOf(":");
  return colon >= 0 ? ref.slice(colon + 1) : ref;
}

export { recordUsage, workspaceCredentials } from "@wakeel/retrieval/service";

/** The engine's `AutonomyPort` for one turn. */
export function autonomyPort(w: AutonomyWiring, turn: AutonomyTurn, code: CodePort): AutonomyPort {
  const now = w.now ?? Date.now;
  let settings: Promise<Awaited<ReturnType<typeof getWorkspace>>["settings"]> | undefined;
  const workspaceSettings = () => {
    settings ??= w.db.withWorkspace(turn.workspaceId, (tx) => getWorkspace(tx)).then((ws) => ws.settings);
    return settings;
  };
  const defaultModel = () => workspaceSettings().then((s) => s.defaultModel);
  const callContext = {
    workspaceId: turn.workspaceId,
    mode: turn.mode,
    botId: turn.botId,
    conversationId: turn.conversationId,
    turnId: turn.turnId,
  };

  // ADR-055: the automatic search uses the turn's shared search service (one citation registry) and
  // the utility model for the query rewrite.
  const knowledge: AutonomyKnowledge | undefined = w.knowledge
    ? {
        search: async (request, citations) => {
          const found = await (w.knowledge as KnowledgePort).search(request, citations, { trigger: "auto" });
          return { passages: found.passages, citations: found.citations };
        },
        rewrite: async (request) => {
          const ref = turn.definition.manifest.settings.models.utility ?? (await workspaceSettings()).utilityModel;
          if (!ref) throw new AppError("model_not_configured");
          const started = now();
          const handle = w.llm.stream({
            model: modelId(ref),
            system: request.system,
            messages: request.messages,
            maxOutputTokens: REWRITE_MAX_OUTPUT_TOKENS,
            // A short, checked task: the lowest effort the model accepts (ADR-058 §2).
            reasoning: "none",
            purpose: request.purpose,
            context: callContext,
          });
          for await (const _chunk of handle.textStream) {
            // The whole text is in `result`, which settles once the stream is read.
          }
          const r = await handle.result;
          return {
            text: r.text,
            call: {
              model: r.model,
              ...(providerOf(r.model) ? { provider: providerOf(r.model) as string } : {}),
              usage: {
                inputTokens: r.usage.inputTokens + (r.usage.cacheWriteTokens ?? 0),
                cachedInputTokens: r.usage.cachedInputTokens,
                outputTokens: r.usage.outputTokens,
              },
              costMicroUsd: r.costMicroUsd,
              finishReason: r.finishReason,
              prompt: {
                system: request.system,
                messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
              },
              completion: r.text,
              startedAt: new Date(started).toISOString(),
              durationMs: Math.max(0, now() - started),
            },
          };
        },
      }
    : undefined;

  const context = async (_input: AutonomyStepInput): Promise<AutonomyContext> => {
    const rows = await w.db.withWorkspace(turn.workspaceId, (tx) =>
      recentTranscript(tx, turn.conversationId, TRANSCRIPT_MESSAGES),
    );
    return {
      definition: turn.definition,
      bot: { name: turn.definition.manifest.name },
      env: turn.env,
      transcript: rows.map((r) => ({ direction: r.direction, payload: r.payload })),
      ...(turn.summary ? { summary: turn.summary } : {}),
      now: new Date(now()).toISOString(),
    };
  };

  const run: AutonomyCode = {
    async run(request) {
      let retrievalCitations = request.retrievalCitations;
      const citationAccess = {
        get: () => retrievalCitations,
        set: (next: SearchCitations | undefined) => {
          retrievalCitations = next;
        },
      };
      const timeoutMs = Math.max(1_000, Math.min(RUN_MAX_MS, request.deadline - now()));
      // A workflow tool ends the block at the call site (ADR-035 §1): the call is never answered and
      // the exec is stopped, so nothing after it runs, tool calls included.
      const stop = new AbortController();
      let suspended: PendingToolCall | undefined;
      // Every call the block made, for its `tool.call` spans (§6.5, task 6.9).
      const tools: ToolCallTrace[] = [];
      let outcome: Awaited<ReturnType<AutonomyRunPort["run"]>>;
      const codeStarted = now();
      try {
        outcome = await w.runPort.run({
          source: request.source,
          scopes: request.scopes,
          tools: request.node.tools.map(manifestEntry),
          timeoutMs,
          memoryMb: RUN_MEMORY_MB,
          idempotencyKey: request.idempotencyKey,
          signal: stop.signal,
          onTool: async (call) => {
            if (suspended) throw new AppError("tool_failed", { tool: call.tool, message: "the block already ended" });
            const tool = request.node.tools.find((t) => t.name === call.tool);
            const blocked = turn.replay && !turn.replay.allowSideEffects && tool?.type === "code" && tool.sideEffects;
            const started = now();
            const record = (end: { output?: Json; error?: string }) =>
              tools.push({
                name: call.tool,
                ...(tool ? { toolId: tool.id } : {}),
                toolType: tool?.type ?? "code",
                sideEffects:
                  tool?.type === "code"
                    ? tool.sideEffects
                    : tool?.type === "table"
                      ? !["find", "get"].includes(call.operation ?? "")
                      : tool?.type === "workflow",
                input: tool?.type === "table" ? null : call.input,
                ...end,
                startedAt: new Date(started).toISOString(),
                durationMs: Math.max(0, now() - started),
              });
            try {
              if (blocked) throw new AppError("replay_side_effect_blocked");
              const output = await callTool(request.node, call, {
                definition: turn.definition,
                code: toolCode(code, citationAccess),
                ...(w.tables ? { table: w.tables.execute } : {}),
                ...(w.knowledge
                  ? {
                      kbSearch: async (query) => {
                        const knowledge = w.knowledge;
                        if (!knowledge) throw new AppError("model_not_configured");
                        const result = await knowledge.search(query, retrievalCitations, { trigger: "tool" });
                        retrievalCitations = result.citations;
                        return result.passages;
                      },
                    }
                  : {}),
                scopes: request.scopes,
                idempotencyKey: request.idempotencyKey,
                warn: (message, data) => w.logger.warn(data, message),
              });
              record(tool?.type === "table" ? {} : { output });
              return output;
            } catch (error) {
              if (!isToolSuspended(error)) {
                record({ error: error instanceof Error ? error.message : String(error) });
                throw error;
              }
              record({});
              suspended = error.pending;
              stop.abort(error);
              return new Promise<never>(() => {});
            }
          },
        });
      } catch (error) {
        if (suspended)
          return {
            ok: false,
            suspended,
            tools,
            ...(retrievalCitations ? { retrievalCitations } : {}),
          } satisfies RunOutcome;
        throw error;
      } finally {
        await w.db
          .withWorkspace(turn.workspaceId, (tx) =>
            insertUsageEvent(tx, {
              kind: "code_ms",
              unit: "ms",
              quantity: Math.max(0, now() - codeStarted),
              mode: turn.mode,
              botId: turn.botId,
              conversationId: turn.conversationId,
              turnId: turn.turnId,
            }),
          )
          .catch(() => w.logger.warn({ code: "usage_write_failed" }, "autonomy code usage was not written"));
      }
      if (suspended)
        return {
          ok: false,
          suspended,
          tools,
          ...(retrievalCitations ? { retrievalCitations } : {}),
        } satisfies RunOutcome;
      const logs = outcome.logs.map((l) => ({ level: l.level, message: l.args.map(logText).join(" ") }));
      if (!outcome.ok) {
        // A sandbox failure that is not the code's own is ours: never hand it to the model as its bug.
        if (outcome.code === "internal_error") throw new AppError("internal_error", {}, { detail: outcome.message });
        return {
          ok: false,
          ...(retrievalCitations ? { retrievalCitations } : {}),
          error: { message: outcome.message, ...(outcome.line !== undefined ? { line: outcome.line } : {}) },
          tools,
        };
      }
      return {
        ok: true,
        ...(retrievalCitations ? { retrievalCitations } : {}),
        // The sandbox cannot tell `return null` from no return; both mean "nothing to read back".
        returned: outcome.value !== null,
        ...(outcome.value !== null ? { value: outcome.value } : {}),
        patches: outcome.patches,
        logs,
        tools,
      } satisfies RunOutcome;
    },
  };

  // Partial reply text streams to SSE listeners (ADR-062); nobody watches an eval run.
  const streams = turn.mode === "eval" ? undefined : w.publish;
  let deltas: DeltaPublisher | undefined;
  const autonomy = createAutonomy({
    model: (input) => ({
      stream: (r) => {
        // Time to the first visible text, for the `llm.call` span: hidden reasoning, the queue at the
        // provider and the network all show up here, not in the generation time after it.
        const calledAt = now();
        let firstTextAt: number | undefined;
        // The handle is returned at once; the model is resolved (one workspace read) inside it.
        const started = defaultModel().then((ws) =>
          w.llm.stream({
            // ADR-068: the engine names a faster model for a call that needs no judgement.
            model: r.model ? r.model.slice(r.model.indexOf(":") + 1) : resolveModel(input.node, turn.definition, ws),
            system: r.system,
            messages: r.messages,
            stop: r.stop,
            temperature: r.temperature,
            ...(r.reasoning ? { reasoning: r.reasoning } : {}),
            purpose: r.purpose,
            context: {
              workspaceId: turn.workspaceId,
              mode: turn.mode,
              botId: turn.botId,
              conversationId: turn.conversationId,
              turnId: turn.turnId,
            },
          }),
        );
        return {
          textStream: {
            async *[Symbol.asyncIterator]() {
              for await (const chunk of (await started).textStream) {
                if (firstTextAt === undefined && chunk !== "") firstTextAt = now();
                yield chunk;
              }
            },
          },
          // What answered and what it cost, for the iteration's `llm.call` span (task 6.9).
          result: started
            .then((h) => h.result)
            .then((r) => ({
              text: r.text,
              finishReason: r.finishReason,
              model: r.model,
              provider: providerOf(r.model),
              usage: {
                inputTokens: r.usage.inputTokens + (r.usage.cacheWriteTokens ?? 0),
                cachedInputTokens: r.usage.cachedInputTokens,
                outputTokens: r.usage.outputTokens,
                ...(r.usage.reasoningTokens ? { reasoningTokens: r.usage.reasoningTokens } : {}),
              },
              costMicroUsd: r.costMicroUsd,
              ...(r.reasoning ? { reasoning: r.reasoning } : {}),
              ...(firstTextAt !== undefined ? { ttftMs: Math.max(0, firstTextAt - calledAt) } : {}),
            })),
        };
      },
    }),
    code: run,
    context,
    now,
    ...(knowledge ? { knowledge } : {}),
    ...(streams
      ? {
          partial: (p: { key: string; index: number; text: string }) => deltas?.partial(p),
          activity: (a: "thinking" | "looking_up") => deltas?.activity(a),
        }
      : {}),
  });
  return {
    step: async (input) => {
      deltas = streams
        ? createDeltaPublisher({
            conversationId: turn.conversationId,
            turnId: turn.turnId,
            publish: streams,
            clock: { now, setTimeout, clearTimeout },
            onError: (err) => w.logger.warn({ err }, "partial text publish failed"),
          })
        : undefined;
      try {
        return (await autonomy.step(input as never)) as never;
      } finally {
        deltas?.close();
        deltas = undefined;
      }
    },
  };
}

/**
 * The engine's model port for AI cards (task 6.7): one streamed call, read to the end, with the
 * workspace's key and one usage event, like the Autonomous Node's calls.
 */
export function aiPort(w: { llm: LlmClient }, turn: AutonomyTurn): AiPort {
  return {
    async complete(request) {
      const handle = w.llm.stream({
        model: modelId(request.model),
        system: request.system,
        messages: request.messages,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
        purpose: request.purpose,
        context: {
          workspaceId: turn.workspaceId,
          mode: turn.mode,
          botId: turn.botId,
          conversationId: turn.conversationId,
          turnId: turn.turnId,
        },
      });
      for await (const _chunk of handle.textStream) {
        // The whole text is in `result`, which settles once the stream is read.
      }
      return { text: (await handle.result).text };
    },
  };
}

function providerOf(model: string): string | undefined {
  try {
    return registry.get(model).provider;
  } catch {
    return undefined;
  }
}

function manifestEntry(tool: Tool): BuilderTool {
  return tool.type === "table" ? { name: tool.name, operations: [...tool.operations] } : { name: tool.name };
}

function logText(arg: unknown): string {
  return typeof arg === "string" ? arg : JSON.stringify(arg);
}

/** The engine's code port as a tool runner: a code tool's exec has the node's scopes, read only. */
function toolCode(
  code: CodePort,
  citations?: { get(): SearchCitations | undefined; set(next: SearchCitations | undefined): void },
): ToolCodeRunner {
  return {
    run: async (request) => {
      const outcome = await code.run({
        ...request,
        scopes: request.scopes as never,
        ...(citations?.get() ? { retrievalCitations: citations.get() } : {}),
      });
      if (outcome.retrievalCitations) citations?.set(outcome.retrievalCitations);
      return outcome.ok
        ? { ok: true, value: outcome.value, patches: outcome.patches, said: outcome.said }
        : { ok: false, message: outcome.message };
    },
  };
}
