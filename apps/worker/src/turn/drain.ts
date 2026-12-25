import { BRAND } from "@wakeel/config";
import type { Span } from "@wakeel/contracts";
import {
  type AgentSpec,
  AppError,
  type BotDefinition,
  emptyState,
  type Json,
  mapPayloadCitations,
  type RetrievalRecord,
  TurnId,
} from "@wakeel/contracts";
import {
  acquireConversationLease,
  agentSpecFor,
  appendAgentEvent,
  appendOutbox,
  assembleDraft,
  clearTableReceipts,
  type Database,
  eventsOfTurn,
  findAgentDraft,
  finishTurn,
  getConversation,
  getEndUser,
  type InboundEventRecord,
  insertBotMessages,
  insertUsageEvent,
  isFirstMessageTurn,
  type Keyring,
  LeaseLostError,
  listRuntimeTableNames,
  listTurnSpans,
  loadConfigEnv,
  loadEvalDefinition,
  loadVersionDefinition,
  type NewOutboxEvent,
  nextUnprocessedEvent,
  type ObjectStore,
  openEndUserCredential,
  recordTurnProgress,
  releaseConversationLease,
  renewConversationLease,
  reserveTurn,
  runningTurnFor,
  startTurn,
  type Tx,
  unprocessedEventsAfter,
  updateEndUser,
  upsertSpans,
  versionToRun,
  workspaceBlock,
  writeConversation,
} from "@wakeel/db";
import type { KnowledgePort } from "@wakeel/engine";
import {
  type AiPort,
  type AutonomyPort,
  type ClockPort,
  type CodePort,
  type EnginePorts,
  jsonBytes,
  runTurn,
  type SandboxPort,
  type StepCommit,
  type TablePort,
  type TurnResult,
  toStepError,
} from "@wakeel/engine";
import {
  countMetric,
  type Logger,
  observeMetric,
  type TraceBefore,
  TraceBuilder,
  type TraceContext,
} from "@wakeel/telemetry";
import type { StaffAlertJob } from "../agent/alerts";
import type { AgentTurnContext } from "../agent/ports";
import { type AgentTurnOutcome, type AgentTurnRun, runAgentTurn } from "../agent/turn";
import type { AutonomyTurn } from "./autonomy";
import { eventScope, isTextMessage } from "./event-scope";
import { botMessageId } from "./message-id";
import { scrubSecrets } from "./redact";
import { replayCodePort, replayPolicy } from "./replay";
import { type TableOperationTrace, turnTables } from "./tables";
import { storeTraceSpans } from "./trace-storage";
import { migrateToVersion } from "./version";

/** ADR-008: a lease lasts 30 s and a heartbeat renews it every 10 s. */
export const LEASE_MS = 30_000;
export const HEARTBEAT_MS = 10_000;

export interface TurnDeps {
  db: Database;
  /** Identifies this worker in `conversations.lease_owner`. */
  owner: string;
  logger: Logger;
  /** The engine's sandbox ports for one turn (a capability token is minted per exec). */
  enginePorts(turn: {
    workspaceId: string;
    conversationId: string;
    turnId: string;
    knowledge?: KnowledgePort;
    tables: { names: string[]; execute: TablePort["execute"] };
  }): {
    sandbox: SandboxPort;
    code: CodePort;
  };
  /** Redis PUBLISH, for `turn-done:<conversationId>:<seq>` (§4.2, §9.3). */
  publish(channel: string, message: string): Promise<void>;
  clock?: ClockPort;
  /** Waits out the coalescing window. Tests pass their own. */
  sleep?(ms: number): Promise<void>;
  leaseMs?: number;
  /** 0 turns the heartbeat off (tests that simulate a dead worker). */
  heartbeatMs?: number;
  traceStore?: Pick<ObjectStore, "put">;
  tracePiiPatterns?: readonly RegExp[];
  /** Writes trace spans; defaults to `upsertSpans`. Tests pass one that fails. */
  writeSpans?(workspaceId: string, spans: readonly Span[]): Promise<void>;
  /**
   * Adds a `webhook` job for the conversation (task 5.2, ADR-028 §4), called after a commit that
   * created deliveries. Optional: without it the janitor still finds them.
   */
  enqueueWebhook?(conversationId: string): Promise<void>;
  /**
   * The Autonomous Node for one turn (task 6.6). Absent: reaching an Autonomous Node fails the step
   * with a clear code, as before the model layer existed.
   */
  autonomy?(turn: AutonomyTurn, code: CodePort, knowledge?: KnowledgePort, tables?: TablePort): AutonomyPort;
  knowledge?(turn: AutonomyTurn, record: (trace: RetrievalRecord) => void): KnowledgePort;
  /** Writes handoff summaries (task 5.4). Absent: summaries are empty. */
  summarizeHandoff?(input: HandoffSummaryInput): Promise<string>;
  /** The model layer for AI cards (task 6.7). Absent: AI cards fail with `model_not_configured`. */
  ai?(turn: AutonomyTurn): AiPort;
  /**
   * Opens config variable values (task 7.3). Absent: `env` is empty, as before config variables
   * existed.
   */
  keyring?: Keyring;
  /**
   * Studio v2 agents (ADR-079). Absent: an agent's turn fails with a clear code. A bot is an agent
   * when it has an agent draft; its turns run on the LangGraph runtime instead of the engine.
   */
  agents?: AgentWorkerDeps;
}

/** What the agent runtime needs from the worker, per turn. */
export interface AgentWorkerDeps {
  llm: AgentTurnRun["ports"]["llm"];
  knowledge(turn: AgentTurnContext): AgentTurnRun["ports"]["knowledge"];
  code(turn: AgentTurnContext): AgentTurnRun["ports"]["code"];
  egress: AgentTurnRun["ports"]["egress"];
  images?: AgentTurnRun["ports"]["images"];
  /** ADR-130: sends mail through egress. */
  mail?: AgentTurnRun["ports"]["mail"];
  /** ADR-130 §3: adds the job that e-mails the team. */
  enqueueAlert?(job: StaffAlertJob): Promise<void>;
}

/** What the worker's handoff summarizer is asked for (task 5.4); `model` is the bot's utility model. */
export interface HandoffSummaryInput {
  workspaceId: string;
  conversationId: string;
  reason: string;
  model: string;
  botId: string;
  turnId: string;
  mode: AutonomyTurn["mode"];
}

/** The turn span's trigger for each inbound kind (ADR-026). */
const TRIGGERS: Record<string, TraceContext["trigger"]> = {
  message: "message",
  event: "event",
  user_update: "user_update",
  tool_result: "tool_result",
  handoff_release: "handoff_release",
  timeout: "timeout",
  run_from: "run_from",
  end: "end",
};

export interface DrainResult {
  /** Turns finished by this call. */
  turns: number;
  /** Why it stopped. */
  stopped: "drained" | "leased_elsewhere" | "lease_lost" | "not_found";
}

export const turnDoneChannel = (conversationId: string, seq: number) => `turn-done:${conversationId}:${seq}`;

/** Published after every commit that wrote outbox rows, so SSE readers fetch them at once (§9.3). */
export const conversationEventsChannel = (conversationId: string) => `conversation-events:${conversationId}`;

/** The turn id the Bridge API minted for this event and returned in its 202, if it is a valid one. */
function plannedTurnId(event: InboundEventRecord): string | undefined {
  const id = event.payload["turnId"];
  return typeof id === "string" && TurnId.safeParse(id).success ? id : undefined;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Processes a conversation's inbox (architecture §4.3): takes the lease, then runs one turn per
 * unprocessed inbound event, oldest first, until none is left. Every step commits in its own
 * transaction fenced by the lease epoch, so a worker that lost the lease stops without writing.
 * A turn a dead worker left running is resumed at its first uncommitted step.
 */
export async function drainConversation(deps: TurnDeps, conversationId: string): Promise<DrainResult> {
  const workspaceId = await deps.db.lookup.conversationWorkspace(conversationId);
  if (!workspaceId) return { turns: 0, stopped: "not_found" };
  const leaseMs = deps.leaseMs ?? LEASE_MS;
  let total = 0;
  // A message can arrive between the last read of the inbox and the release; look again then.
  for (let round = 0; round < 3; round++) {
    const epoch = await deps.db.withWorkspace(workspaceId, (tx) =>
      acquireConversationLease(tx, conversationId, deps.owner, leaseMs),
    );
    if (epoch === undefined) {
      countMetric("wakeel_lease_contention_total");
      return { turns: total, stopped: "leased_elsewhere" };
    }
    const run = new ConversationRun(deps, workspaceId, conversationId, epoch);
    const outcome = await run.drain();
    total += outcome.turns;
    if (outcome.stopped === "lease_lost") return { turns: total, stopped: "lease_lost" };
    const more = await deps.db.withWorkspace(workspaceId, (tx) => nextUnprocessedEvent(tx, conversationId));
    if (!more) break;
  }
  return { turns: total, stopped: "drained" };
}

class ConversationRun {
  readonly #log: Logger;
  #heartbeat: NodeJS.Timeout | undefined;
  /** The open turn's trace (task 4.7) and the values before the next step, for its variable diff. */
  #trace: TraceBuilder | undefined;
  #before: TraceBefore | undefined;
  /** Plaintext of this turn's secret config values, scrubbed from every span (task 7.3). */
  #secrets: readonly string[] = [];

  constructor(
    readonly deps: TurnDeps,
    readonly workspaceId: string,
    readonly conversationId: string,
    readonly epoch: number,
  ) {
    this.#log = deps.logger.child({ conversationId, workspaceId, leaseEpoch: epoch });
  }

  #tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.deps.db.withWorkspace(this.workspaceId, fn);
  }

  async drain(): Promise<{ turns: number; stopped: "drained" | "lease_lost" }> {
    this.#startHeartbeat();
    let turns = 0;
    try {
      for (;;) {
        const done = await this.#nextTurn();
        if (!done) break;
        turns++;
      }
      await this.#tx((tx) => releaseConversationLease(tx, this.conversationId, this.epoch));
      return { turns, stopped: "drained" };
    } catch (error) {
      if (error instanceof LeaseLostError) {
        this.#log.warn("lease lost to another worker; stopping without further writes");
        return { turns, stopped: "lease_lost" };
      }
      throw error;
    } finally {
      if (this.#heartbeat) clearInterval(this.#heartbeat);
    }
  }

  #startHeartbeat(): void {
    const every = this.deps.heartbeatMs ?? HEARTBEAT_MS;
    if (every <= 0) return;
    this.#heartbeat = setInterval(() => {
      void this.#tx((tx) =>
        renewConversationLease(tx, this.conversationId, this.epoch, this.deps.leaseMs ?? LEASE_MS),
      ).catch((err: unknown) => this.#log.error({ err }, "lease heartbeat failed"));
    }, every);
    this.#heartbeat.unref();
  }

  /** Runs the turn for the oldest unprocessed event. False when the inbox is empty. */
  async #nextTurn(): Promise<boolean> {
    const loaded = await this.#tx(async (tx) => {
      const event = await nextUnprocessedEvent(tx, this.conversationId);
      if (!event) return undefined;
      const turn = await runningTurnFor(tx, event.id);
      const before = await getConversation(tx, this.conversationId);
      if (await findAgentDraft(tx, before.botId)) {
        // An agent (ADR-079): follow a publish by moving the pin; its memory is the conversation's.
        if (!turn) await followPublishedAgent(tx, this.conversationId, this.epoch);
        const conversation = await getConversation(tx, this.conversationId);
        const spec = await agentSpecFor(tx, conversation.botId, conversation.versionId);
        const config = this.deps.keyring
          ? await loadConfigEnv(
              tx,
              this.deps.keyring,
              this.workspaceId,
              conversation.botId,
              conversation.versionId && conversation.mode !== "eval" ? "production" : "draft",
            )
          : { values: {}, secrets: [] };
        // ADR-107: what the host app stored about the user, and the credential its tools forward.
        const endUser = await getEndUser(tx, conversation.endUserId);
        const credential = this.deps.keyring
          ? await openEndUserCredential(tx, this.deps.keyring, {
              workspaceId: this.workspaceId,
              endUserId: conversation.endUserId,
              now: new Date((this.deps.clock ?? { now: () => Date.now() }).now()),
            }).catch((err: unknown) => {
              // A credential that will not open is treated as absent: the tool says the person must
              // sign in again, and the failure is visible here with its code.
              this.#log.error({ err, code: "end_user_credential_unreadable" }, "end-user credential did not open");
              return undefined;
            })
          : undefined;
        return {
          agent: true as const,
          event,
          conversation,
          spec,
          turn,
          config,
          endUser: { attributes: endUser.attributes, ...(credential ? { credential } : {}) },
        };
      }
      // A resumed turn finishes on the version it started with; a new one first follows a publish.
      const migrated = turn ? undefined : await followPublishedVersion(tx, this.conversationId, this.epoch);
      const conversation = await getConversation(tx, this.conversationId);
      const definition =
        conversation.mode === "eval"
          ? await loadEvalDefinition(tx, conversation.botId, conversation.connectionId)
          : await loadDefinition(tx, conversation.botId, conversation.versionId);
      // A published version runs with production values; the draft with draft values (ADR-037).
      const config = this.deps.keyring
        ? await loadConfigEnv(
            tx,
            this.deps.keyring,
            this.workspaceId,
            conversation.botId,
            conversation.versionId && conversation.mode !== "eval" ? "production" : "draft",
          )
        : { values: {}, secrets: [] };
      return { agent: false as const, event, conversation, definition, turn, migrated, config };
    });
    if (!loaded) return false;
    if (loaded.agent) return this.#agentTurn(loaded);
    const { event, conversation, definition, migrated, config } = loaded;
    const replay = replayPolicy(conversation.mode, event.payload);
    this.#secrets = config.secrets;

    let turn = loaded.turn;
    if (!turn && conversation.mode === "live") {
      // ADR-085: classic bots are metered against the month's allowance; refusing their turns
      // follows with the engine's failure path.
      await this.#tx((tx) => reserveTurn(tx, event.id, new Date((this.deps.clock ?? { now: () => Date.now() }).now())));
    }
    if (!turn) {
      const group = await this.#coalesce(event, definition);
      turn = await this.#tx((tx) =>
        startTurn(tx, {
          conversationId: this.conversationId,
          botId: conversation.botId,
          versionId: conversation.versionId,
          epoch: this.epoch,
          eventIds: group.map((e) => e.id),
          ...(plannedTurnId(event) ? { id: plannedTurnId(event) } : {}),
        }),
      );
    }
    const { events, user, state } = await this.#tx(async (tx) => ({
      events: await eventsOfTurn(tx, (turn as { id: string }).id),
      user: await getEndUser(tx, conversation.endUserId),
      state: (await getConversation(tx, this.conversationId)).state,
    }));
    const log = this.#log.child({ turnId: turn.id, eventSeq: event.seq, resumedAt: turn.stepCount || undefined });
    log.info("turn started");

    const clock = this.deps.clock ?? { now: () => Date.now() };
    // The trace (ADR-026): a resumed turn continues from the spans the last worker stored.
    const turnId = turn.id;
    const stored = loaded.turn
      ? await this.#tx((tx) => listTurnSpans(tx, turnId)).catch((err: unknown) => {
          log.warn({ err }, "trace read failed; the resumed trace starts again");
          return [] as Span[];
        })
      : [];
    this.#trace = new TraceBuilder(
      {
        workspaceId: this.workspaceId,
        botId: conversation.botId,
        conversationId: this.conversationId,
        turnId,
        mode: conversation.mode as TraceContext["mode"],
        trigger: TRIGGERS[event.kind] ?? "event",
        versionId: conversation.versionId,
      },
      definition,
      stored,
    );
    this.#before = { state, user: { vars: user.vars, attributes: user.attributes } };
    this.#queueSpans(this.#trace.turnStarted(new Date(clock.now())));
    if (migrated) this.#queueSpans(this.#trace.versionMigrated(migrated, new Date(clock.now())));
    const summarize = this.deps.summarizeHandoff;
    const modelTurn: AutonomyTurn = {
      workspaceId: this.workspaceId,
      conversationId: this.conversationId,
      botId: conversation.botId,
      turnId: turn.id,
      mode: conversation.mode as AutonomyTurn["mode"],
      definition,
      ...(state.summary ? { summary: state.summary.text } : {}),
      env: config.values,
      ...(replay ? { replay: { allowSideEffects: replay.allowSideEffects } } : {}),
    };
    const retrievalTraces: RetrievalRecord[] = [];
    const knowledge = this.deps.knowledge?.(modelTurn, (record) => retrievalTraces.push(record));
    const tableOps: TableOperationTrace[] = [];
    const tableNames = await this.#tx((tx) => listRuntimeTableNames(tx, conversation.botId));
    const tables = turnTables(this.deps.db, { ...modelTurn, epoch: this.epoch }, (op) => tableOps.push(op));
    const sandbox = this.deps.enginePorts({
      workspaceId: this.workspaceId,
      conversationId: this.conversationId,
      turnId: turn.id,
      ...(knowledge ? { knowledge } : {}),
      tables: { names: tableNames, execute: tables.execute },
    });
    const rawCode = sandbox.code;
    const code: CodePort = {
      run: async (request) => {
        const started = clock.now();
        try {
          return await rawCode.run(request);
        } finally {
          await this.#tx((tx) =>
            insertUsageEvent(tx, {
              kind: "code_ms",
              unit: "ms",
              quantity: Math.max(0, clock.now() - started),
              mode: modelTurn.mode,
              botId: modelTurn.botId,
              conversationId: modelTurn.conversationId,
              turnId: modelTurn.turnId,
            }),
          ).catch(() => this.#log.warn({ code: "usage_write_failed" }, "code usage was not written"));
        }
      },
    };
    const guardedCode: CodePort =
      conversation.mode === "eval"
        ? {
            run: async () => {
              throw new AppError("eval_side_effect_blocked");
            },
          }
        : code;
    const autonomy = this.deps.autonomy?.(modelTurn, guardedCode, knowledge, tables);
    const ai = this.deps.ai?.(modelTurn);
    const ports: EnginePorts = {
      ...sandbox,
      code: replay ? replayCodePort(guardedCode, replay.allowSideEffects) : guardedCode,
      tables,
      ...(knowledge ? { knowledge } : {}),
      ...(autonomy ? { autonomy } : {}),
      ...(ai ? { ai } : {}),
      clock,
      ...(summarize
        ? {
            handoffSummary: ({ reason }) =>
              summarize({
                workspaceId: this.workspaceId,
                conversationId: this.conversationId,
                reason,
                model: definition.manifest.settings.models.utility,
                botId: conversation.botId,
                turnId: turn.id,
                mode: modelTurn.mode,
              }),
          }
        : {}),
      commitStep: (commit) =>
        this.#commitStep(
          {
            ...commit,
            ...(retrievalTraces.length ? { retrieval: retrievalTraces.splice(0) } : {}),
            ...(tableOps.length ? { tableOps: tableOps.splice(0) } : {}),
          },
          conversation,
          turn.id,
        ),
      emitEphemeral: async (e) => {
        await this.#tx((tx) =>
          this.#appendOutbox(tx, conversation, [
            { type: e.type, payload: { turnId: turn.id, data: e.data } as Record<string, Json>, ephemeral: true },
          ]),
        );
        await this.#notify();
      },
    };

    let result: TurnResult | undefined;
    let crash: unknown;
    try {
      result = await runTurn(
        {
          turnId: turn.id,
          definition,
          state,
          event: eventScope(events, conversation, user),
          user: { vars: user.vars, attributes: user.attributes },
          env: config.values,
          startedAt: turn.startedAt.getTime(),
          committedSteps: turn.stepCount,
        },
        ports,
      );
    } catch (error) {
      if (error instanceof LeaseLostError) throw error;
      crash = error;
    }

    const durationMs = Math.max(0, Math.round(clock.now() - turn.startedAt.getTime()));
    const touch = event.kind === "message" || event.kind === "event";
    const timeout = result?.state.inactivityTimeoutMinutes ?? definition.manifest.settings.inactivityTimeoutMinutes;
    if (result) {
      await this.#tx(async (tx) => {
        await writeConversation(tx, this.conversationId, this.epoch, {
          touchActivity: touch,
          timeoutMinutes: timeout,
          // A timeout run that leaves the conversation open starts a new period from now; otherwise
          // the deadline stays in the past and the janitor re-runs the trigger on every scan.
          expiryFromNow: event.kind === "timeout",
        });
        await this.#appendOutbox(tx, conversation, [
          {
            type: "turn.completed",
            payload: {
              turnId: turn.id,
              data: { status: result.status, messageCount: result.messageCount, durationMs },
            },
          },
        ]);
        await finishTurn(tx, {
          turnId: turn.id,
          status: result.status,
          stepCount: result.stepSeq,
          ...(result.error ? { error: { ...result.error } } : {}),
        });
      });
      log.info({ status: result.status, steps: result.stepSeq, durationMs }, "turn finished");
    } else {
      // A defect, not a builder error: never leave the event to be retried forever (CLAUDE.md §9).
      const error = toStepError(crash, turn.id);
      log.error({ err: crash, code: error.code }, "turn crashed");
      await this.#tx(async (tx) => {
        await writeConversation(tx, this.conversationId, this.epoch, { touchActivity: touch });
        await this.#appendOutbox(tx, conversation, [
          {
            type: "error",
            payload: { turnId: turn.id, data: { code: error.code, message: error.message, retryable: true } },
          },
          {
            type: "turn.completed",
            payload: { turnId: turn.id, data: { status: "failed", messageCount: 0, durationMs } },
          },
        ]);
        await finishTurn(tx, { turnId: turn.id, status: "failed", stepCount: turn.stepCount, error: { ...error } });
        if (conversation.mode === "live") await clearTableReceipts(tx, turn.id);
      });
    }

    observeMetric("wakeel_turn_duration_seconds", { mode: modelTurn.mode }, durationMs / 1000);
    this.#queueSpans(
      this.#trace.turnFinished(
        { status: result?.status ?? "failed", stepSeq: result?.stepSeq ?? turn.stepCount },
        new Date(clock.now()),
      ),
    );
    this.#trace = undefined;
    await this.#notify();
    const status = result?.status ?? "failed";
    for (const e of events) {
      await this.deps
        .publish(turnDoneChannel(this.conversationId, e.seq), JSON.stringify({ turnId: turn.id, status }))
        .catch((err: unknown) => log.warn({ err }, "turn-done publish failed"));
    }
    // The person has the reply; the trace is finished before this turn's work is over.
    await this.#spanWrites;
    return true;
  }

  /**
   * An agent's turn (ADR-079). Consecutive text messages already waiting are answered together; the
   * agent's memory is its checkpoints, so nothing else of the conversation state is used.
   */
  async #agentTurn(loaded: {
    event: InboundEventRecord;
    conversation: Awaited<ReturnType<typeof getConversation>>;
    spec: AgentSpec | undefined;
    turn: Awaited<ReturnType<typeof runningTurnFor>>;
    config: { values: Record<string, string>; secrets: string[] };
    endUser: { attributes: Record<string, Json>; credential?: string };
  }): Promise<boolean> {
    const { event, conversation, spec, config, endUser } = loaded;
    // The credential is scrubbed like a secret value (ADR-107 §2).
    this.#secrets = endUser.credential ? [...config.secrets, endUser.credential] : config.secrets;
    const clock = this.deps.clock ?? { now: () => Date.now() };
    let turn = loaded.turn;
    if (!turn) {
      const following = isTextMessage(event)
        ? await this.#tx((tx) => unprocessedEventsAfter(tx, this.conversationId, event.seq))
        : [];
      const group = [event];
      for (const next of following) {
        if (next.seq !== (group.at(-1) as InboundEventRecord).seq + 1 || !isTextMessage(next)) break;
        group.push(next);
      }
      turn = await this.#tx((tx) =>
        startTurn(tx, {
          conversationId: this.conversationId,
          botId: conversation.botId,
          versionId: conversation.versionId,
          epoch: this.epoch,
          eventIds: group.map((e) => e.id),
          ...(plannedTurnId(event) ? { id: plannedTurnId(event) } : {}),
        }),
      );
    }
    const turnId = turn.id;
    if (event.kind === "timeout") return this.#agentFollowUp({ event, conversation, spec, turnId });
    const events = await this.#tx((tx) => eventsOfTurn(tx, turnId));
    const log = this.#log.child({ turnId, eventSeq: event.seq, agent: true });
    log.info("agent turn started");
    const ctx = {
      workspaceId: this.workspaceId,
      botId: conversation.botId,
      conversationId: this.conversationId,
      turnId,
      epoch: this.epoch,
      mode: conversation.mode as "live" | "emulator" | "eval",
      connectionId: conversation.connectionId,
    };
    let outcome: AgentTurnOutcome;
    // Why this turn was refused before it ran, as the trace and the client see it.
    let refused: { code: string; title: string; fix: string } | undefined;
    const refuse = (e: AppError) => ({ code: e.code, title: e.title, fix: e.fix });
    // ADR-098 §4: a suspended or lapsed workspace runs no turns in any mode. The Bridge refuses new
    // messages; this catches the ones queued before the suspension.
    const blocked = await this.#tx((tx) => workspaceBlock(tx, new Date(clock.now())));
    // ADR-085: a live turn counts against the month's allowance once per inbound event; emulator and
    // eval traffic never does. Over the allowance the turn fails with a code instead of running.
    const quota =
      blocked === undefined && ctx.mode === "live"
        ? await this.#tx((tx) => reserveTurn(tx, event.id, new Date(clock.now())))
        : { allowed: true, used: 0 };
    if (blocked !== undefined) {
      outcome = { status: "failed", messageCount: 0, result: undefined };
      refused = refuse(new AppError(blocked, { contactEmail: BRAND.contactEmail }));
      log.warn({ code: blocked }, "agent turn refused: the workspace's subscription stops turns");
    } else if (!quota.allowed) {
      outcome = { status: "failed", messageCount: 0, result: undefined };
      refused = refuse(new AppError("plan_limit_reached", { limit: String(quota.used), resource: "AI turns a month" }));
      log.warn({ code: "plan_limit_reached", used: quota.used }, "agent turn refused: monthly AI turns used up");
    } else if (!spec || !this.deps.agents) {
      outcome = { status: "failed", messageCount: 0, result: undefined };
      log.error({ code: spec ? "agents_not_configured" : "agent_spec_missing" }, "agent turn could not run");
    } else {
      const agents = this.deps.agents;
      outcome = await runAgentTurn({
        db: this.deps.db,
        log,
        ctx,
        spec,
        events,
        endUser: endUser.attributes,
        ports: {
          llm: agents.llm,
          knowledge: agents.knowledge(ctx),
          code: agents.code(ctx),
          egress: agents.egress,
          ...(agents.images ? { images: agents.images } : {}),
          ...(agents.mail ? { mail: agents.mail } : {}),
          ...(this.deps.keyring ? { keyring: this.deps.keyring } : {}),
          secret: async (name) => config.values[name],
          ...(endUser.credential ? { credential: endUser.credential } : {}),
          // ADR-110 §3: bound tool fields read the same record ADR-107 loaded above, in this
          // conversation's workspace, so another workspace's user can never fill one.
          endUser: {
            attributes: endUser.attributes,
            ...(conversation.externalId ? { conversation: conversation.externalId } : {}),
          },
          redact: this.#secrets,
        },
        publish: this.deps.publish,
        appendOutbox: (tx, outbox) => this.#appendOutbox(tx, conversation, outbox),
        notify: () => this.#notify(),
        now: () => new Date(clock.now()),
      });
    }
    const durationMs = Math.max(0, Math.round(clock.now() - turn.startedAt.getTime()));
    const failed = outcome.status === "failed";
    const error = outcome.result?.error ?? refused;
    // ADR-130 §4: the wait for the customer starts when a reply reached them.
    const followUp = ctx.mode === "live" && !failed && outcome.status !== "handed_off" ? spec?.followUp : undefined;
    if (ctx.mode === "live" && spec?.alerts) {
      const { newConversation, handoff } = spec.alerts;
      if (newConversation && (await this.#tx((tx) => isFirstMessageTurn(tx, this.conversationId, turnId))))
        await this.#alert(turnId, "new");
      if (handoff && outcome.status === "handed_off") await this.#alert(turnId, "handoff");
    }
    await this.#tx(async (tx) => {
      await writeConversation(tx, this.conversationId, this.epoch, {
        touchActivity: event.kind === "message",
        timeoutMinutes: followUp?.minutes ?? null,
        ...(outcome.status === "handed_off"
          ? {}
          : {
              state: {
                ...emptyState(),
                status: outcome.status === "waiting" ? "waiting_external" : followUp ? "waiting_input" : "idle",
              },
            }),
      });
      await this.#appendOutbox(tx, conversation, [
        ...(failed
          ? [
              {
                type: "error" as const,
                payload: {
                  turnId,
                  data: {
                    code: error?.code ?? "turn_failed",
                    message: error?.title ?? "The agent could not answer this message",
                    retryable: true,
                  },
                },
              },
            ]
          : []),
        {
          type: "turn.completed",
          payload: { turnId, data: { status: outcome.status, messageCount: outcome.messageCount, durationMs } },
        },
      ]);
      await finishTurn(tx, {
        turnId,
        status: outcome.status,
        stepCount: outcome.result?.modelCalls ?? 0,
        ...(failed
          ? {
              error: {
                code: error?.code ?? "turn_failed",
                message: error?.title ?? "The agent could not answer",
                fix: error?.fix ?? "",
              },
            }
          : {}),
      });
    });
    observeMetric("wakeel_turn_duration_seconds", { mode: ctx.mode }, durationMs / 1000);
    const runError = outcome.result?.error;
    // A failed turn says why in the log, not only in the trace (already masked by errorDetail).
    if (outcome.status === "failed")
      log.warn(
        { status: outcome.status, durationMs, code: runError?.code, detail: runError?.detail },
        "agent turn failed",
      );
    else log.info({ status: outcome.status, messages: outcome.messageCount, durationMs }, "agent turn finished");
    await this.#notify();
    for (const e of events) {
      await this.deps
        .publish(turnDoneChannel(this.conversationId, e.seq), JSON.stringify({ turnId, status: outcome.status }))
        .catch((err: unknown) => log.warn({ err }, "turn-done publish failed"));
    }
    return true;
  }

  /** Asks for a staff alert. A queue that is down costs the alert, never the reply. */
  async #alert(turnId: string, kind: StaffAlertJob["kind"]): Promise<void> {
    const { workspaceId, conversationId } = this;
    await this.deps.agents
      ?.enqueueAlert?.({ workspaceId, conversationId, turnId, kind })
      .catch((err: unknown) =>
        this.#log.error({ err, turnId, code: "staff_alert_not_queued" }, "staff alert was not queued"),
      );
  }

  /**
   * ADR-130 §4: the customer said nothing for the agent's set time, so the conversation goes to a
   * person, once. No model runs and no AI turn is counted. Everything is one transaction, so a
   * worker that dies here sends nothing twice.
   */
  async #agentFollowUp(input: {
    event: InboundEventRecord;
    conversation: Awaited<ReturnType<typeof getConversation>>;
    spec: AgentSpec | undefined;
    turnId: string;
  }): Promise<boolean> {
    const { event, conversation, spec, turnId } = input;
    const at = new Date((this.deps.clock ?? { now: () => Date.now() }).now());
    const [newer, blocked] = await this.#tx(async (tx) => [
      await unprocessedEventsAfter(tx, this.conversationId, event.seq),
      await workspaceBlock(tx, at),
    ]);
    const followUp = spec?.followUp;
    // A message that arrived after this event was written, or moved the timer, wins over it.
    const due =
      followUp !== undefined &&
      conversation.mode === "live" &&
      conversation.expiresAt !== null &&
      conversation.expiresAt <= at &&
      ["waiting_input", "waiting_external"].includes(conversation.status) &&
      newer.length === 0 &&
      blocked === undefined;
    if (due && spec?.alerts?.handoff) await this.#alert(turnId, "handoff");
    const status = due ? "handed_off" : "completed";
    const reason = due ? followUp.note || `No reply from the customer for ${followUp.minutes} minutes.` : "";
    await this.#tx(async (tx) => {
      const outbox: NewOutboxEvent[] = [];
      if (due && followUp.message) {
        const payload = { type: "text" as const, text: followUp.message, format: "plain" as const };
        const id = botMessageId(turnId, 1, 0);
        const [row] = await insertBotMessages(tx, this.conversationId, [{ id, type: "text", payload, turnId }]);
        if (!row) throw new Error("insert returned no row");
        outbox.push({
          type: "message.created",
          payload: {
            turnId,
            data: {
              message: {
                id: row.id,
                conversationId: this.conversationId,
                seq: row.seq,
                direction: "out",
                payload,
                citations: [],
                turnId,
                createdAt: row.createdAt.toISOString(),
              },
            },
          },
        });
      }
      if (due) {
        const handoff = { reason, summary: "" };
        await writeConversation(tx, this.conversationId, this.epoch, {
          state: { ...emptyState(), status: "handed_off" },
          handoff,
          timeoutMinutes: null,
        });
        outbox.push({ type: "handoff.requested", payload: { turnId, data: { ...handoff, variables: {} } } });
        await appendAgentEvent(tx, {
          botId: conversation.botId,
          conversationId: this.conversationId,
          turnId,
          event: {
            type: "tool_finished",
            at: at.toISOString(),
            callId: "follow-up",
            agent: "main",
            tool: "follow_up",
            ms: 0,
            ok: true,
            output: JSON.stringify({ minutes: followUp.minutes }),
          },
        });
      } else if (newer.length === 0 && conversation.expiresAt !== null && conversation.expiresAt <= at) {
        // Turned off, or not live: without this the janitor would raise the same event forever.
        await writeConversation(tx, this.conversationId, this.epoch, { timeoutMinutes: null });
      }
      const messageCount = due && followUp.message ? 1 : 0;
      outbox.push({ type: "turn.completed", payload: { turnId, data: { status, messageCount, durationMs: 0 } } });
      await this.#appendOutbox(tx, conversation, outbox);
      await finishTurn(tx, { turnId, status, stepCount: 0 });
    });
    this.#log.info({ turnId, due }, "customer follow-up handled");
    await this.#notify();
    await this.deps
      .publish(turnDoneChannel(this.conversationId, event.seq), JSON.stringify({ turnId, status }))
      .catch((err: unknown) => this.#log.warn({ err }, "turn-done publish failed"));
    return true;
  }

  /**
   * Coalescing (§4.3): when the bot asks for it and the event is a text message, wait the window and
   * take every text message that followed it without anything else in between.
   */
  async #coalesce(event: InboundEventRecord, definition: BotDefinition): Promise<InboundEventRecord[]> {
    const replay = replayPolicy("emulator", event.payload);
    if (replay) {
      const following = await this.#tx((tx) => unprocessedEventsAfter(tx, this.conversationId, event.seq));
      return [event, ...following.filter((next) => replayPolicy("emulator", next.payload)?.group === replay.group)];
    }
    const windowMs = definition.manifest.settings.coalesceWindowMs;
    if (windowMs <= 0 || !isTextMessage(event)) return [event];
    await (this.deps.sleep ?? realSleep)(windowMs);
    const following = await this.#tx((tx) => unprocessedEventsAfter(tx, this.conversationId, event.seq));
    const group = [event];
    for (const next of following) {
      if (next.seq !== (group.at(-1) as InboundEventRecord).seq + 1 || !isTextMessage(next)) break;
      group.push(next);
    }
    return group;
  }

  /**
   * Writes spans outside any step transaction (ADR-009): a failing trace store is logged and the
   * turn goes on. Readers are told afterwards with the step's own notification.
   */
  /**
   * Span writes of the current turn, in order. They run behind the turn instead of in front of the
   * reply: a step's payloads go to the object store (up to 2 s), and on 2026-11-30 that held every
   * reply back by about half a second after the model had finished. The turn awaits them at its end.
   */
  #spanWrites: Promise<void> = Promise.resolve();

  #queueSpans(written: readonly Span[]): void {
    this.#spanWrites = this.#spanWrites.then(() => this.#writeSpans(written));
  }

  async #writeSpans(written: readonly Span[]): Promise<void> {
    if (written.length === 0) return;
    // The redaction set (task 7.3): no secret config value is ever stored in a span.
    const spans = scrubSecrets(written, this.#secrets);
    try {
      if (this.deps.writeSpans) await this.deps.writeSpans(this.workspaceId, spans);
      else if (this.deps.traceStore) {
        await storeTraceSpans(
          this.deps.db,
          this.deps.traceStore,
          this.workspaceId,
          written,
          this.#secrets,
          this.deps.tracePiiPatterns ?? [],
          () => this.#log.warn({ code: "trace_payload_write_failed" }, "trace payload was not stored"),
        );
      } else await this.#tx((tx) => upsertSpans(tx, spans));
    } catch {
      countMetric("wakeel_trace_failures_total", { reason: "write" });
      this.#log.warn({ spans: spans.length, code: "trace_write_failed" }, "trace spans were not written");
    }
  }

  /** Best-effort: SSE readers also poll, so a lost notification only delays them. */
  async #notify(): Promise<void> {
    await this.#wakeWebhooks();
    await this.deps
      .publish(conversationEventsChannel(this.conversationId), "")
      .catch((err: unknown) => this.#log.warn({ err }, "conversation-events publish failed"));
  }

  /** Deliveries created by commits whose `webhook` job is not enqueued yet. */
  #deliveriesCreated = 0;

  /** `appendOutbox` with this conversation's fence and clock, counting the deliveries it creates. */
  async #appendOutbox(tx: Tx, conversation: { connectionId: string }, events: readonly NewOutboxEvent[]) {
    const at = new Date((this.deps.clock ?? Date).now());
    this.#deliveriesCreated += await appendOutbox(
      tx,
      { conversationId: this.conversationId, connectionId: conversation.connectionId, epoch: this.epoch, at },
      events,
    );
  }

  /** Best-effort, after the commit: the janitor finds deliveries whose job was never added. */
  async #wakeWebhooks(): Promise<void> {
    if (this.#deliveriesCreated === 0 || !this.deps.enqueueWebhook) return;
    this.#deliveriesCreated = 0;
    await this.deps
      .enqueueWebhook(this.conversationId)
      .catch((err: unknown) => this.#log.warn({ err }, "webhook enqueue failed"));
  }

  /** One step, one transaction (§4.4 "Persistence"): state, messages, outbox, user, step counter. */
  async #commitStep(
    commit: StepCommit & { tableOps?: TableOperationTrace[] },
    conversation: { connectionId: string; endUserId: string; mode: string },
    turnId: string,
  ) {
    await this.#tx(async (tx) => {
      const ended = commit.events.find((e) => e.type === "conversation.ended");
      const handoff = commit.events.find((e) => e.type === "handoff.requested");
      await writeConversation(tx, this.conversationId, this.epoch, {
        state: commit.state,
        stateBytes: jsonBytes(commit.state),
        endedReason:
          commit.state.status === "ended"
            ? ended?.type === "conversation.ended"
              ? ended.data.reason
              : "completed"
            : null,
        handoff:
          commit.state.status === "handed_off" && handoff?.type === "handoff.requested"
            ? (handoff.data as unknown as Record<string, Json>)
            : commit.state.status === "handed_off"
              ? undefined
              : null,
      });
      const outgoing = commit.messages.map((payload) =>
        mapPayloadCitations(payload, commit.state.retrievalCitations?.sources ?? {}),
      );
      const stored = await insertBotMessages(
        tx,
        this.conversationId,
        outgoing.map((m, i) => ({
          id: botMessageId(turnId, commit.stepSeq, i),
          type: m.payload.type,
          payload: m.payload as unknown as Record<string, Json>,
          citations: m.citations,
          turnId,
        })),
      );
      const outbox: NewOutboxEvent[] = stored.map((row, i) => ({
        type: "message.created",
        payload: {
          turnId,
          data: {
            message: {
              id: row.id,
              conversationId: this.conversationId,
              seq: row.seq,
              direction: "out",
              payload: outgoing[i]?.payload as unknown as Json,
              citations: outgoing[i]?.citations ?? [],
              turnId,
              createdAt: row.createdAt.toISOString(),
            },
          },
        },
      }));
      for (const e of commit.events)
        outbox.push({ type: e.type, payload: { turnId, data: e.data as unknown as Json } });
      await this.#appendOutbox(tx, conversation, outbox);
      if (commit.user) await updateEndUser(tx, conversation.endUserId, commit.user);
      await recordTurnProgress(tx, turnId, commit.stepSeq);
      if (conversation.mode === "live") await clearTableReceipts(tx, turnId, commit.stepSeq);
    });
    // The step's messages reach SSE listeners first; its spans follow in the background (below).
    await this.#notify();
    // The step's spans, after its commit: an uncommitted step never appears in the trace.
    if (this.#trace && this.#before) {
      this.#queueSpans(this.#trace.stepCommitted(commit, this.#before, new Date((this.deps.clock ?? Date).now())));
      this.#before = {
        state: commit.state,
        user: {
          vars: commit.user?.vars ?? this.#before.user.vars,
          attributes: commit.user?.attributes ?? this.#before.user.attributes,
        },
      };
    }
  }
}

/**
 * Moves a live conversation on a production connection to the bot's published version when it differs
 * from the one it is pinned to (architecture §3.2, task 7.2), and returns what to record in the
 * trace. Nothing happens for draft conversations or before the first publish.
 */
async function followPublishedVersion(
  tx: Tx,
  conversationId: string,
  epoch: number,
): Promise<Extract<Span, { kind: "version.migrated" }>["attrs"] | undefined> {
  const conversation = await getConversation(tx, conversationId);
  const run = await versionToRun(tx, conversation);
  // Emulator and eval conversations run what they were started on, even on a production connection.
  if (
    conversation.mode !== "live" ||
    run.target !== "production" ||
    !run.publishedVersionId ||
    run.publishedVersionId === conversation.versionId
  )
    return undefined;
  const next = await loadVersionDefinition(tx, run.publishedVersionId);
  const previous = conversation.versionId ? await loadVersionDefinition(tx, conversation.versionId) : undefined;
  const user = await getEndUser(tx, conversation.endUserId);
  const m = migrateToVersion({
    state: conversation.state,
    userVars: user.vars,
    next,
    ...(previous ? { previous } : {}),
  });
  await writeConversation(tx, conversationId, epoch, {
    versionId: run.publishedVersionId,
    ...(m.positionKept ? {} : { state: m.state, stateBytes: Buffer.byteLength(JSON.stringify(m.state)) }),
  });
  if (m.dropped.some((d) => d.scope === "user")) await updateEndUser(tx, conversation.endUserId, { vars: m.userVars });
  return {
    fromVersionId: conversation.versionId,
    toVersionId: run.publishedVersionId,
    positionKept: m.positionKept,
    dropped: m.dropped,
  };
}

/**
 * An agent conversation on a production connection moves to the newly published version at the
 * start of its next turn. Its memory is its checkpoints, which do not depend on the version.
 */
async function followPublishedAgent(tx: Tx, conversationId: string, epoch: number): Promise<void> {
  const conversation = await getConversation(tx, conversationId);
  const run = await versionToRun(tx, conversation);
  if (conversation.mode !== "live" || run.target !== "production" || !run.publishedVersionId) return;
  if (run.publishedVersionId === conversation.versionId) return;
  await writeConversation(tx, conversationId, epoch, { versionId: run.publishedVersionId });
}

/**
 * The definition a conversation runs: its pinned version, or the draft when it has none (emulator
 * conversations and `target=draft` connections, architecture §3.2).
 */
async function loadDefinition(tx: Tx, botId: string, versionId: string | null): Promise<BotDefinition> {
  return versionId === null ? assembleDraft(tx, botId) : loadVersionDefinition(tx, versionId);
}
