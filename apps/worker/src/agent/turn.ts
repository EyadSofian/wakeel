import {
  confirmCard,
  confirmLanguage,
  type RunTurnOptions,
  runTurn,
  StoreCheckpointSaver,
  type TurnInput,
  type TurnResult,
} from "@wakeel/agents";
import { activityMessage, conversationDeltasChannel } from "@wakeel/bridge";
import {
  type AgentRunEvent,
  type AgentSpec,
  ApprovalDecision,
  type BotMessagePayload,
  type CardBody,
  emptyState,
  type Json,
  UserMessagePayload,
} from "@wakeel/contracts";
import {
  type Database,
  type InboundEventRecord,
  insertAgentEvents,
  insertBotMessages,
  type NewOutboxEvent,
  type Tx,
  writeConversation,
} from "@wakeel/db";
import type { Logger } from "@wakeel/telemetry";
import { z } from "zod";
import type { DeltaClock } from "../turn/deltas";
import { botMessageId } from "../turn/message-id";
import { agentEventsChannel, createAgentDeltas } from "./deltas";
import { type AgentPortDeps, type AgentTurnContext, agentPorts, dbCheckpointStore } from "./ports";

/**
 * One agent turn in the worker (ADR-079): turns the inbound events into the runtime's input, runs
 * the agent, and makes its work visible everywhere it is read:
 *
 * - reply text streams to Bridge SSE readers as `message.delta` (ADR-062) while the model writes, at
 *   a steady pace rather than one frame per token (ADR-091);
 * - every run event is published on `agent-events:<conversation>` for the Studio's live run view
 *   (tokens merged per window), and stored (tokens excepted) as the turn's trace for the Runs screen;
 * - each finished message is stored and put in the outbox at once, so webhooks and SSE get it
 *   without waiting for the rest of the turn.
 */

export { agentEventsChannel };

/** ADR-093 §3: one page card is a `card` message, two or three a `carousel`; none is no message. */
export function cardsMessage(cards: readonly CardBody[]): BotMessagePayload | undefined {
  const [first] = cards;
  if (!first) return undefined;
  if (cards.length === 1) return { type: "card", ...first };
  return { type: "carousel", items: [...cards] };
}

/** An approval arrives as an inbound `event` named `agent.approval` (Studio test chat or the Bridge). */
export const APPROVAL_EVENT = "agent.approval";
const ApprovalPayload = z.object({ decisions: z.array(ApprovalDecision).min(1).max(20) });

/** The newest `metadata` among the turn's events: the host's facts about this message (ADR-107 §1). */
function newestMetadata(events: readonly InboundEventRecord[]): Record<string, Json> | undefined {
  for (let i = events.length - 1; i >= 0; i--) {
    const m = (events[i] as InboundEventRecord).payload["metadata"];
    if (m !== null && typeof m === "object" && !Array.isArray(m)) {
      // The team's own link (ADR-130 §3) is for the staff alert; the model could repeat it.
      const { conversationUrl: _team, ...facts } = m as Record<string, Json>;
      return facts;
    }
  }
  return undefined;
}

/**
 * The runtime's input from the turn's events; `undefined` when there is nothing to answer. `user`
 * is what the host stored about the end user; with the newest metadata it becomes the turn's user
 * context, which the runtime sends to the model only when it changed (ADR-107 §1).
 */
export function turnInput(
  events: readonly InboundEventRecord[],
  user: Record<string, Json> = {},
): TurnInput | undefined {
  const [first] = events;
  if (!first) return undefined;
  if (first.kind === "event" && first.payload["name"] === APPROVAL_EVENT) {
    const parsed = ApprovalPayload.safeParse(first.payload["payload"]);
    return parsed.success ? { kind: "approval", decisions: parsed.data.decisions } : undefined;
  }
  if (first.kind !== "message") return undefined;
  const texts = events.flatMap((e) => {
    const parsed = UserMessagePayload.safeParse(e.payload["message"]);
    if (!parsed.success) return [];
    const m = parsed.data;
    if (m.type === "text") return [m.text];
    if (m.type === "postback") return [m.label ?? m.value];
    if (m.type === "image") return [`[The user sent an image${m.caption ? `: ${m.caption}` : ""}]`];
    if (m.type === "file") return [`[The user sent a file: ${m.name}]`];
    if (m.type === "location") return [`[The user shared a location: ${m.latitude}, ${m.longitude}]`];
    return [];
  });
  const text = texts.join("\n").trim();
  if (!text) return undefined;
  const metadata = newestMetadata(events);
  return { kind: "message", text, context: { user, ...(metadata ? { message: metadata } : {}) } };
}

export interface AgentTurnRun {
  db: Database;
  log: Logger;
  ctx: AgentTurnContext & { connectionId: string };
  spec: AgentSpec;
  events: readonly InboundEventRecord[];
  /** What the host app stored about the end user (ADR-107 §1); never the credential. */
  endUser?: Record<string, Json>;
  ports: Omit<AgentPortDeps, "handoff" | "now" | "db">;
  publish(channel: string, message: string): Promise<void>;
  appendOutbox(tx: Tx, events: readonly NewOutboxEvent[]): Promise<void>;
  notify(): Promise<void>;
  now(): Date;
  /** Paces the streamed reply text; real timers unless a test passes a fake clock. */
  clock?: DeltaClock;
  signal?: AbortSignal;
}

export interface AgentTurnOutcome {
  /** The turn's status as `turns.status` and `turn.completed` name it. */
  status: "completed" | "waiting" | "handed_off" | "failed";
  messageCount: number;
  result: TurnResult | undefined;
}

const STATUS: Record<TurnResult["status"], AgentTurnOutcome["status"]> = {
  completed: "completed",
  waiting_approval: "waiting",
  stopped: "failed",
  failed: "failed",
};

/** Runs one agent turn. Never throws for agent failures: they come back as a failed outcome with events. */
export async function runAgentTurn(run: AgentTurnRun): Promise<AgentTurnOutcome> {
  const { db, ctx } = run;
  const tx = <T>(fn: (t: Tx) => Promise<T>) => db.withWorkspace(ctx.workspaceId, fn);
  const input = turnInput(run.events, run.endUser);
  if (!input) return { status: "completed", messageCount: 0, result: undefined };

  let messageCount = 0;
  let handedOff = false;
  let seq = 0;
  let pendingEvents: AgentRunEvent[] = [];
  // Stored behind the run, in order; a failing write is logged and the run goes on (ADR-009).
  let writes: Promise<void> = Promise.resolve();
  const flushEvents = () => {
    const batch = pendingEvents;
    pendingEvents = [];
    if (batch.length === 0) return;
    writes = writes.then(async () => {
      try {
        seq = await tx((t) =>
          insertAgentEvents(t, {
            botId: ctx.botId,
            conversationId: ctx.conversationId,
            turnId: ctx.turnId,
            fromSeq: seq,
            events: batch,
          }),
        );
      } catch (err) {
        run.log.warn({ err, code: "agent_events_write_failed" }, "agent run events were not stored");
      }
    });
  };

  // Partial reply text for Bridge SSE readers (one message key per model step) and the run events
  // for the Studio's live view, both paced (ADR-091).
  const live = createAgentDeltas({
    conversationId: ctx.conversationId,
    turnId: ctx.turnId,
    publish: run.publish,
    clock: run.clock ?? { now: () => run.now().getTime(), setTimeout, clearTimeout },
    onError: (err) => run.log.warn({ err }, "publish failed"),
  });
  const publishQuiet = (channel: string, message: string) =>
    run.publish(channel, message).catch((err: unknown) => run.log.warn({ err }, "publish failed"));

  // Messages are written in order, each in its own transaction, as soon as the agent finishes one.
  // A message's page cards (ADR-093 §4) are stored right after its text, in the same transaction, so
  // they keep the place under the text where the streamed cards were shown.
  let messages: Promise<void> = Promise.resolve();
  const storeMessage = (text: string, cards: readonly CardBody[] = []) => {
    const payloads: BotMessagePayload[] = [];
    if (text) payloads.push({ type: "text", text, format: "markdown" });
    const card = cardsMessage(cards);
    if (card) payloads.push(card);
    storePayloads(payloads);
  };
  const storePayloads = (payloads: BotMessagePayload[]) => {
    if (payloads.length === 0) return;
    const indexes = payloads.map(() => messageCount++);
    messages = messages.then(async () => {
      await tx(async (t) => {
        const rows = await insertBotMessages(
          t,
          ctx.conversationId,
          payloads.map((payload, i) => ({
            id: botMessageId(ctx.turnId, 1, indexes[i] as number),
            type: payload.type,
            payload: payload as unknown as Record<string, Json>,
            turnId: ctx.turnId,
          })),
        );
        await run.appendOutbox(
          t,
          rows.map((row, i) => ({
            type: "message.created",
            payload: {
              turnId: ctx.turnId,
              data: {
                message: {
                  id: row.id,
                  conversationId: ctx.conversationId,
                  seq: row.seq,
                  direction: "out",
                  payload: payloads[i] as unknown as Json,
                  citations: [],
                  turnId: ctx.turnId,
                  createdAt: row.createdAt.toISOString(),
                },
              },
            },
          })),
        );
      });
      await run.notify();
    });
  };

  const connections = new Map<string, string>();
  const emit = (event: AgentRunEvent) => {
    if (event.type === "tool_finished") {
      const connectionName = connections.get(event.tool);
      if (connectionName) event = { ...event, connectionName };
    }
    live.event(event);
    if (event.type === "token") return;
    if (event.type === "tool_started" && event.agent === "main") {
      void publishQuiet(
        conversationDeltasChannel(ctx.conversationId),
        activityMessage({ turnId: ctx.turnId, activity: "looking_up" }),
      );
    }
    if (event.type === "message") storeMessage(event.text, event.cards);
    pendingEvents.push(event);
    if (
      event.type === "step_finished" ||
      event.type === "tool_finished" ||
      event.type === "run_finished" ||
      event.type === "approval_required"
    ) {
      flushEvents();
    }
  };

  const config = run.ports;
  const ports = agentPorts(
    {
      ...config,
      onConnectorConnection: (tool, name) => connections.set(tool, name),
      db,
      now: run.now,
      // ADR-107 §3: the model's own summary is what the person taking over reads first.
      handoff: async (reason, summary) => {
        handedOff = true;
        await tx(async (t) => {
          await writeConversation(t, ctx.conversationId, ctx.epoch, {
            state: { ...emptyState(), status: "handed_off" },
            handoff: { reason, summary },
          });
          await run.appendOutbox(t, [
            {
              type: "handoff.requested",
              payload: { turnId: ctx.turnId, data: { reason, summary, variables: {} } },
            },
          ]);
        });
        await run.notify();
      },
    },
    ctx,
  );

  emit({
    type: "run_started",
    at: run.now().toISOString(),
    turnId: ctx.turnId,
    conversationId: ctx.conversationId,
    botId: ctx.botId,
  });
  const options: RunTurnOptions = {
    spec: run.spec,
    ports,
    checkpointer: new StoreCheckpointSaver(dbCheckpointStore(db, ctx.workspaceId)),
    threadId: ctx.conversationId,
    input,
    emit,
    ...(run.signal ? { signal: run.signal } : {}),
    // ADR-128 step 3: only the Studio test chat (and evals) can give a person's approval. A live
    // channel (web chat, Inbox, WhatsApp) has no one to ask, so such a tool hands off instead of
    // waiting. A tool the customer confirms (step 2) pauses everywhere: the customer is there.
    approver: ctx.mode === "live" ? "none" : "person",
  };
  let result: TurnResult | undefined;
  try {
    result = await runTurn(options);
  } catch (err) {
    // runTurn reports agent failures itself; reaching here is a defect in the runtime.
    run.log.error({ err }, "agent runtime crashed");
    emit({
      type: "run_finished",
      at: run.now().toISOString(),
      ms: 0,
      status: "failed",
      tokens: { input: 0, cachedInput: 0, output: 0, reasoning: 0 },
      error: {
        code: "internal_error",
        title: "Something went wrong on our side",
        fix: "Try again. If it keeps happening, contact support.",
      },
    });
  }
  // ADR-128 step 2: the customer is asked on a card the runtime draws (never the model), in every
  // channel: buttons where the channel has them, a numbered list elsewhere. Their answer comes back
  // as the next message and the runtime reads it.
  if (result?.status === "waiting_approval" && result.pending.length > 0 && result.pending.every((p) => p.confirm)) {
    const hints = [input.kind === "message" ? input.text : undefined, ...run.spec.tools.map((t) => t.confirmText)];
    storePayloads([confirmCard(run.spec, result.pending, confirmLanguage(run.spec, hints))]);
  }
  live.close();
  flushEvents();
  await messages;
  await writes;
  const status: AgentTurnOutcome["status"] = handedOff ? "handed_off" : result ? STATUS[result.status] : "failed";
  return { status, messageCount, result };
}
