import type { ClosingCategory, CycleStatus, Handler } from "@wakeel/contracts";

/**
 * The conversation cycle rules (ADR-113 §3), ported from Avenor's inbox as concepts: statuses open,
 * pending, snoozed, resolved; a handler that is separate from status; automation that stops when a
 * person takes part and resumes only on an explicit, audited action. Pure: no clock, no database.
 * Every function returns a new state or a refusal code; the caller writes it in one transaction
 * with the thread row locked.
 */
export interface CycleState {
  status: CycleStatus;
  handler: Handler;
  ownerId: string | null;
  aiPaused: boolean;
  snoozedUntil: Date | null;
  snoozeUntilReply: boolean;
}

export type OwnershipReason =
  | "opened"
  | "claim"
  | "assign"
  | "takeover"
  | "release"
  | "handoff"
  | "routing"
  | "resume_ai"
  | "reply"
  | "resolve";

/** What to append to `ownership_changes`; absent when handler and owner did not change. */
export interface OwnershipDraft {
  fromHandler: Handler;
  toHandler: Handler;
  fromOwnerId: string | null;
  toOwnerId: string | null;
  reason: OwnershipReason;
}

export type CycleRefusal =
  | "cycle_resolved"
  | "already_owned"
  | "no_agent"
  | "ai_not_paused"
  | "summary_required"
  | "snooze_needs_time"
  | "snooze_in_past"
  | "not_snoozed"
  | "not_a_member";

export type CycleResult =
  | { ok: true; cycle: CycleState; change: OwnershipDraft | null }
  | { ok: false; code: CycleRefusal };

const ok = (cycle: CycleState, before: CycleState, reason: OwnershipReason): CycleResult => ({
  ok: true,
  cycle,
  change:
    before.handler === cycle.handler && before.ownerId === cycle.ownerId
      ? null
      : {
          fromHandler: before.handler,
          toHandler: cycle.handler,
          fromOwnerId: before.ownerId,
          toOwnerId: cycle.ownerId,
          reason,
        },
});
const refuse = (code: CycleRefusal): CycleResult => ({ ok: false, code });

const base = (): CycleState => ({
  status: "open",
  handler: "unassigned",
  ownerId: null,
  aiPaused: false,
  snoozedUntil: null,
  snoozeUntilReply: false,
});

/**
 * The state of a new cycle. With an agent on the channel and automation not held, the agent
 * answers; otherwise the previous owner keeps a returning customer (sticky owner) when still
 * assignable; otherwise it waits unassigned.
 */
export function openCycle(input: { hasAgent: boolean; stickyOwnerId?: string | null }): CycleResult {
  const empty = base();
  if (input.hasAgent) return ok({ ...empty, handler: "ai" }, { ...empty, handler: "unassigned" }, "opened");
  if (input.stickyOwnerId) {
    return ok({ ...empty, handler: "member", ownerId: input.stickyOwnerId }, empty, "routing");
  }
  return { ok: true, cycle: empty, change: null };
}

/**
 * A customer message on a live cycle: it wakes a snoozed or pending cycle. Returns the state; the
 * caller opens a new cycle (`openCycle`) when there is none or the last one is resolved.
 */
export function onInbound(cycle: CycleState): CycleState {
  if (cycle.status === "snoozed" || cycle.status === "pending") {
    return { ...cycle, status: "open", snoozedUntil: null, snoozeUntilReply: false };
  }
  return cycle;
}

/**
 * A member replies. On an unowned cycle, or one the agent holds, the reply claims it. On a cycle
 * another member owns it is allowed (the composer already warned) and ownership does not move.
 * Either way automation stops until someone presses Resume AI.
 */
export function onMemberReply(cycle: CycleState, memberId: string): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  const next: CycleState = { ...cycle, aiPaused: true, snoozedUntil: null, snoozeUntilReply: false };
  if (cycle.status === "snoozed") next.status = "open";
  if (cycle.ownerId === null || cycle.handler !== "member") {
    next.handler = "member";
    next.ownerId = memberId;
  }
  return ok(next, cycle, "reply");
}

/** A member takes an unassigned or agent-held cycle. Someone else's cycle needs `assign`. */
export function claim(cycle: CycleState, memberId: string): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  if (cycle.handler === "member" && cycle.ownerId !== memberId) return refuse("already_owned");
  return ok({ ...cycle, handler: "member", ownerId: memberId, aiPaused: true }, cycle, "claim");
}

/**
 * A manager moves the cycle to a member (`takeover` when it was someone else's, `assign` otherwise)
 * or releases it (`null`), which leaves it unassigned and automation still paused.
 */
export function assign(cycle: CycleState, toMemberId: string | null): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  if (toMemberId === null) {
    return ok({ ...cycle, handler: "unassigned", ownerId: null, aiPaused: true }, cycle, "release");
  }
  const takeover = cycle.handler === "member" && cycle.ownerId !== null && cycle.ownerId !== toMemberId;
  return ok(
    { ...cycle, handler: "member", ownerId: toMemberId, aiPaused: true },
    cycle,
    takeover ? "takeover" : "assign",
  );
}

/** The agent hands over: the cycle goes to people, and the agent stays silent until Resume AI. */
export function handoff(cycle: CycleState): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  return ok(
    {
      ...cycle,
      status: "open",
      handler: "unassigned",
      ownerId: null,
      aiPaused: true,
      snoozedUntil: null,
      snoozeUntilReply: false,
    },
    cycle,
    "handoff",
  );
}

/** The explicit, audited "Resume AI". Never called by anything but a person's action. */
export function resumeAi(cycle: CycleState, hasAgent: boolean): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  if (!hasAgent) return refuse("no_agent");
  if (!cycle.aiPaused && cycle.handler === "ai") return refuse("ai_not_paused");
  return ok({ ...cycle, handler: "ai", ownerId: null, aiPaused: false }, cycle, "resume_ai");
}

/** Waiting for the customer: the clocks pause (ADR-113 §3). */
export function setPending(cycle: CycleState): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  return ok({ ...cycle, status: "pending" }, cycle, "reply");
}

export function snooze(cycle: CycleState, input: { until?: Date; untilReply: boolean }, now: Date): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  if (input.until === undefined && !input.untilReply) return refuse("snooze_needs_time");
  if (input.until !== undefined && input.until <= now) return refuse("snooze_in_past");
  return ok(
    { ...cycle, status: "snoozed", snoozedUntil: input.until ?? null, snoozeUntilReply: input.untilReply },
    cycle,
    "reply",
  );
}

/** The timer fired for a snoozed cycle. */
export function wake(cycle: CycleState): CycleResult {
  if (cycle.status !== "snoozed") return refuse("not_snoozed");
  return ok({ ...cycle, status: "open", snoozedUntil: null, snoozeUntilReply: false }, cycle, "reply");
}

/**
 * Resolves the cycle. A closing summary can be required by a workspace setting. Auto-resolve
 * (`bySystem`) is recorded as the system's, not a person's, so it never counts as a human resolution.
 */
export function resolve(
  cycle: CycleState,
  input: { category: ClosingCategory; summary?: string; summaryRequired: boolean },
): CycleResult {
  if (cycle.status === "resolved") return refuse("cycle_resolved");
  if (input.summaryRequired && (input.summary === undefined || input.summary.trim() === ""))
    return refuse("summary_required");
  return ok({ ...cycle, status: "resolved", snoozedUntil: null, snoozeUntilReply: false }, cycle, "resolve");
}

/**
 * First-response clocks (ADR-113 §8): the first reply of any kind, and the first substantive human
 * one. Automation, system lines and notes never count as human.
 */
export function responseClocks(
  current: { firstResponseAt: Date | null; firstHumanReplyAt: Date | null },
  author: "member" | "agent" | "automation" | "business_app" | "system",
  at: Date,
): { firstResponseAt: Date | null; firstHumanReplyAt: Date | null } {
  const human = author === "member" || author === "business_app";
  const counts = human || author === "agent" || author === "automation";
  return {
    firstResponseAt: current.firstResponseAt ?? (counts ? at : null),
    firstHumanReplyAt: current.firstHumanReplyAt ?? (human ? at : null),
  };
}
