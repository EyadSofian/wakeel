import { z } from "zod";
import { BotId, ConversationId, IsoDateTime, Json, TurnId } from "./common";
import { CardBody, MAX_PAGE_CARDS } from "./message";
import { WorkspaceCardRunRef } from "./workspace-card-fields";

/**
 * What a running agent reports while it works (ADR-079 §1 "Streaming"). The runtime emits these
 * events; the worker forwards them to the Studio playground and the Bridge SSE stream, and turns
 * them into trace spans for the Runs tab. One stream per turn, in order.
 *
 * `agent` names who did the work: `main` for the agent itself, otherwise a sub-agent's name.
 * Inputs and outputs are previews: redacted and cut to a size a screen can show.
 */

export const AGENT_MAIN = "main";
export const AgentName = z.string().min(1).max(48);

export const RunTokens = z.object({
  input: z.number().int().nonnegative().default(0),
  cachedInput: z.number().int().nonnegative().default(0),
  output: z.number().int().nonnegative().default(0),
  reasoning: z.number().int().nonnegative().default(0),
});
export type RunTokens = z.infer<typeof RunTokens>;

/** A failure as people read it: what happened and how to fix it (CLAUDE.md §9). */
export const RunError = z.object({
  code: z.string().min(1).max(64),
  title: z.string().max(300),
  fix: z.string().max(500),
  /** What the provider or tool actually said, with keys and tokens masked, for the trace. */
  detail: z.string().max(500).optional(),
});
export type RunError = z.infer<typeof RunError>;

/** Longest text kept in an input or output preview. */
export const RUN_PREVIEW_CHARS = 2000;
const Preview = z.string().max(RUN_PREVIEW_CHARS + 32);

const at = { at: IsoDateTime };

export const AgentRunEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("run_started"), ...at, turnId: TurnId, conversationId: ConversationId, botId: BotId }),
  /** A model call begins. */
  z.object({
    type: z.literal("step_started"),
    ...at,
    stepId: z.string().min(1).max(64),
    agent: AgentName,
    model: z.string().max(100),
  }),
  /** Reply text as it is written. Only the main agent's final words reach the user. */
  z.object({ type: z.literal("token"), stepId: z.string().min(1).max(64), agent: AgentName, text: z.string() }),
  z.object({
    type: z.literal("step_finished"),
    ...at,
    stepId: z.string().min(1).max(64),
    agent: AgentName,
    model: z.string().max(100),
    ms: z.number().int().nonnegative(),
    tokens: RunTokens,
    toolCalls: z.number().int().nonnegative(),
    error: RunError.optional(),
  }),
  z.object({
    type: z.literal("tool_started"),
    ...at,
    callId: z.string().min(1).max(128),
    agent: AgentName,
    tool: z.string().max(64),
    card: WorkspaceCardRunRef.optional(),
    input: Preview,
  }),
  z.object({
    type: z.literal("tool_finished"),
    ...at,
    callId: z.string().min(1).max(128),
    agent: AgentName,
    tool: z.string().max(64),
    card: WorkspaceCardRunRef.optional(),
    ms: z.number().int().nonnegative(),
    ok: z.boolean(),
    output: Preview,
    error: RunError.optional(),
  }),
  /** Knowledge searched before the model, without a tool call (`autoRetrieve`). */
  z.object({
    type: z.literal("retrieval"),
    ...at,
    agent: AgentName,
    knowledge: z.string().max(64),
    query: z.string().max(2000),
    hits: z.number().int().nonnegative(),
    ms: z.number().int().nonnegative(),
  }),
  /** The run paused: these tool calls wait for a person's decision. */
  z.object({
    type: z.literal("approval_required"),
    ...at,
    actions: z.array(z.object({ callId: z.string().min(1).max(128), tool: z.string().max(64), input: Preview })).min(1),
  }),
  /**
   * ADR-093 §4: the page cards of the message the main agent is writing in `stepId`, all of them so
   * far, sent as soon as a card's tag is complete. Every card was resolved from the turn's own hits.
   */
  z.object({
    type: z.literal("cards"),
    stepId: z.string().min(1).max(64),
    cards: z.array(CardBody).min(1).max(MAX_PAGE_CARDS),
  }),
  /** One finished message the user sees, with the page cards that go under it (ADR-093). */
  z.object({
    type: z.literal("message"),
    ...at,
    text: z.string(),
    cards: z.array(CardBody).max(MAX_PAGE_CARDS).optional(),
    /** Card codes the model wrote that resolved to no page of this turn's hits, or past the limit. */
    droppedCards: z.array(z.string().max(16)).max(20).optional(),
  }),
  z.object({
    type: z.literal("run_finished"),
    ...at,
    ms: z.number().int().nonnegative(),
    status: z.enum(["completed", "waiting_approval", "stopped", "failed"]),
    tokens: RunTokens,
    error: RunError.optional(),
  }),
]);
export type AgentRunEvent = z.infer<typeof AgentRunEvent>;
export type AgentRunEventType = AgentRunEvent["type"];
export type AgentRunEventInput = z.input<typeof AgentRunEvent>;

/** A person's answer to `approval_required`, one per action. */
export const ApprovalDecision = z.object({
  callId: z.string().min(1).max(128),
  decision: z.enum(["approve", "reject"]),
  /** Shown to the model on reject, so it can ask what to do instead. */
  note: z.string().max(500).optional(),
});
export type ApprovalDecision = z.infer<typeof ApprovalDecision>;

/** Where the Architect's work stands while it drafts an agent from a description. */
export const ArchitectEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("thinking"), text: z.string().max(500) }),
  z.object({ type: z.literal("token"), text: z.string() }),
  z.object({ type: z.literal("spec"), spec: Json }),
  z.object({ type: z.literal("done"), message: z.string().max(4000) }),
  z.object({ type: z.literal("error"), error: RunError }),
]);
export type ArchitectEvent = z.infer<typeof ArchitectEvent>;

/** Days the home cards show; the API returns twice as many so the change can compare two weeks. */
export const ACTIVITY_DAYS = 7;

/**
 * `GET …/agents/activity`: each agent's live traffic for the last `2 × ACTIVITY_DAYS` UTC days,
 * oldest first, one number per day in `days` (zero when quiet). Test traffic is not counted.
 */
export const AgentActivity = z.object({
  days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  data: z.array(
    z.object({
      botId: z.string(),
      messages: z.array(z.number().int().min(0)),
      errors: z.array(z.number().int().min(0)),
    }),
  ),
});
export type AgentActivity = z.infer<typeof AgentActivity>;
