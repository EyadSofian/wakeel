import {
  AppError,
  type ChannelKind,
  type ClosingCategory,
  type ErrorCode,
  type InboxMessageKind,
  type Json,
  newId,
  type SendReplyRequest,
  type SnoozeRequest,
} from "@wakeel/contracts";
import {
  channelIdentities,
  inboxChannels,
  inboxMessages,
  inboxThreads,
  internalNotes,
  outboundMessages,
  type Tx,
  threadCycles,
  threadReadStates,
} from "@wakeel/db";
import { and, asc, desc, eq, gt, ne, or, sql } from "drizzle-orm";
import { windowFor } from "../capabilities";
import type { CycleRefusal, CycleResult, CycleState } from "../cycle";
import * as rules from "../cycle";
import { partKey, planReply } from "../files";
import { previewText } from "../search";
import { recordOwnership, stateColumns, toState } from "./cycles";
import { workspaceNow } from "./ids";
import { attachToMessage, uploadsForReply } from "./media";
import { ticketFollows } from "./ticket-sync";

/**
 * What a member can do to a thread (ADR-113). Each action locks the thread row, applies the pure
 * rule from `../cycle`, writes the result and its history in the same transaction, and maps a
 * refusal to a catalogue error. None of them sends anything itself: a reply becomes a queued
 * `outbound_messages` row that the dispatcher sends after re-validating it (ADR-114 §4).
 */

const REFUSALS: Record<CycleRefusal, ErrorCode> = {
  cycle_resolved: "cycle_resolved",
  already_owned: "thread_already_owned",
  no_agent: "no_agent_on_channel",
  ai_not_paused: "ai_not_paused",
  summary_required: "closing_summary_required",
  snooze_needs_time: "snooze_needs_time",
  snooze_in_past: "snooze_in_past",
  not_snoozed: "not_snoozed",
  not_a_member: "forbidden",
};

function must(result: CycleResult): Extract<CycleResult, { ok: true }> {
  if (!result.ok) throw new AppError(REFUSALS[result.code]);
  return result;
}

export interface Locked {
  thread: typeof inboxThreads.$inferSelect;
  channel: typeof inboxChannels.$inferSelect;
  cycle: typeof threadCycles.$inferSelect | undefined;
  contactId: string | null;
}

/** Locks the thread and returns it with its channel, identity's contact and live cycle, if any. */
export async function lockThread(tx: Tx, threadId: string): Promise<Locked> {
  const [thread] = await tx.select().from(inboxThreads).where(eq(inboxThreads.id, threadId)).for("update");
  if (!thread) throw new AppError("not_found");
  const [channel] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, thread.channelId));
  if (!channel) throw new AppError("not_found");
  const [identity] = await tx
    .select({ contactId: channelIdentities.contactId })
    .from(channelIdentities)
    .where(eq(channelIdentities.id, thread.identityId));
  const [cycle] = await tx
    .select()
    .from(threadCycles)
    .where(and(eq(threadCycles.threadId, thread.id), ne(threadCycles.status, "resolved")))
    .for("update");
  return { thread, channel, cycle, contactId: identity?.contactId ?? null };
}

const hasAgentOn = (c: Locked["channel"]) => c.botId !== null && c.bridgeConnectionId !== null && c.status === "active";

/** A line the whole team sees in the thread: assigned, handed over, resolved. Never sent. */
export async function insertSystemMessage(
  tx: Tx,
  thread: Locked["thread"],
  cycleId: string | null,
  body: string,
  payload: Record<string, Json> = {},
): Promise<{ id: string; seq: number }> {
  const [fresh] = await tx
    .update(inboxThreads)
    .set({ nextSeq: sql`${inboxThreads.nextSeq} + 1`, updatedAt: sql`now()` })
    .where(eq(inboxThreads.id, thread.id))
    .returning({ seq: sql<number>`(${inboxThreads.nextSeq} - 1)::bigint`.mapWith(Number) });
  if (!fresh) throw new AppError("not_found");
  const id = newId("imsg");
  await tx.insert(inboxMessages).values({
    id,
    workspaceId: workspaceNow,
    threadId: thread.id,
    channelId: thread.channelId,
    cycleId,
    seq: fresh.seq,
    direction: "outbound",
    authorType: "system",
    kind: "system",
    body,
    payload,
  });
  return { id, seq: fresh.seq };
}

async function applyToCycle(
  tx: Tx,
  locked: Locked,
  result: Extract<CycleResult, { ok: true }>,
  actor: string | null,
  extra: Partial<typeof threadCycles.$inferInsert> = {},
  now: Date = new Date(),
): Promise<CycleState> {
  if (!locked.cycle) throw new AppError("cycle_resolved");
  await tx
    .update(threadCycles)
    .set({ ...stateColumns(result.cycle), ...extra, updatedAt: sql`now()` })
    .where(eq(threadCycles.id, locked.cycle.id));
  await recordOwnership(tx, locked.cycle.id, result.change, actor);
  await ticketFollows(tx, locked.thread.id, result.cycle, result.change, {
    actor,
    at: now,
    solution: extra.closingSummary,
  });
  return result.cycle;
}

export interface ReplyResult {
  /** The first message of the reply; one with files has a message per file (ADR-133 §2). */
  messageId: string;
  outboundId: string;
  /** Every send of the reply, in the order they leave. */
  outboundIds: string[];
  seq: number;
  /** The reply was already accepted with this client key; nothing new was queued. */
  replayed: boolean;
}

/** The sends already accepted under this client key, or null when it is new. */
export async function replayOf(tx: Tx, threadId: string, clientKey: string): Promise<ReplyResult | null> {
  const rows = await tx
    .select({ id: outboundMessages.id, messageId: outboundMessages.messageId, seq: inboxMessages.seq })
    .from(outboundMessages)
    .innerJoin(inboxMessages, eq(inboxMessages.id, outboundMessages.messageId))
    .where(
      and(
        eq(outboundMessages.threadId, threadId),
        or(
          eq(outboundMessages.clientKey, clientKey),
          sql`starts_with(${outboundMessages.clientKey}, ${`${clientKey}#`})`,
        ),
      ),
    )
    .orderBy(asc(inboxMessages.seq));
  const [first] = rows;
  if (!first) return null;
  return {
    messageId: first.messageId,
    outboundId: first.id,
    outboundIds: rows.map((r) => r.id),
    seq: first.seq,
    replayed: true,
  };
}

/**
 * A member is writing: they take the live cycle, or open one on a resolved thread, and the response
 * clocks move. Returns the cycle the message belongs to.
 */
export async function beginReply(tx: Tx, locked: Locked, membershipId: string, now: Date): Promise<string> {
  let cycleRow = locked.cycle;
  if (cycleRow) {
    const r = must(rules.onMemberReply(toState(cycleRow), membershipId));
    await applyToCycle(tx, locked, r, membershipId);
  } else {
    // Writing first on a resolved thread opens a new cycle owned by the writer.
    const open = must(rules.openCycle({ hasAgent: false }));
    const r = must(rules.onMemberReply(open.cycle, membershipId));
    const [row] = await tx
      .insert(threadCycles)
      .values({
        id: newId("cyc"),
        workspaceId: workspaceNow,
        threadId: locked.thread.id,
        ...stateColumns(r.cycle),
        openedAt: now,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    cycleRow = row;
    await recordOwnership(tx, row.id, r.change, membershipId);
    // A ticket reopened after its conversation ended goes to whoever writes to the customer again.
    await ticketFollows(tx, locked.thread.id, r.cycle, r.change, { actor: membershipId, at: now });
  }
  const clocks = rules.responseClocks(
    { firstResponseAt: cycleRow.firstResponseAt, firstHumanReplyAt: cycleRow.firstHumanReplyAt },
    "member",
    now,
  );
  await tx
    .update(threadCycles)
    .set({ firstResponseAt: clocks.firstResponseAt, firstHumanReplyAt: clocks.firstHumanReplyAt })
    .where(eq(threadCycles.id, cycleRow.id));
  return cycleRow.id;
}

export interface QueuedPart {
  kind: InboxMessageKind;
  body: string | null;
  payload?: Record<string, Json>;
  attachmentId?: string;
}

/** Writes a member's reply: one message and one queued send per part, in order. */
export async function queueReply(
  tx: Tx,
  locked: Locked,
  input: {
    cycleId: string;
    membershipId: string;
    clientKey: string;
    parts: readonly QueuedPart[];
    replyToId?: string;
    now: Date;
  },
): Promise<ReplyResult> {
  const { thread, channel } = locked;
  const queued: { messageId: string; outboundId: string }[] = [];
  for (const [i, part] of input.parts.entries()) {
    const messageId = newId("imsg");
    await tx.insert(inboxMessages).values({
      id: messageId,
      workspaceId: workspaceNow,
      threadId: thread.id,
      channelId: channel.id,
      cycleId: input.cycleId,
      seq: thread.nextSeq + i,
      direction: "outbound",
      authorType: "member",
      authorMemberId: input.membershipId,
      kind: part.kind,
      body: part.body,
      replyToId: i === 0 ? (input.replyToId ?? null) : null,
      payload: part.payload ?? {},
    });
    if (part.attachmentId) await attachToMessage(tx, part.attachmentId, messageId);
    const outboundId = newId("iout");
    await tx.insert(outboundMessages).values({
      id: outboundId,
      workspaceId: workspaceNow,
      messageId,
      threadId: thread.id,
      channelId: channel.id,
      source: "member",
      clientKey: partKey(input.clientKey, i),
    });
    queued.push({ messageId, outboundId });
  }
  const [first] = queued;
  const last = input.parts.at(-1);
  if (!first || !last) throw new Error("a reply has at least one part");
  const lastSeq = thread.nextSeq + input.parts.length - 1;
  await tx
    .update(inboxThreads)
    .set({
      nextSeq: lastSeq + 1,
      lastMessageAt: input.now,
      lastDirection: "outbound",
      preview: previewText(last.body) ?? `[${last.kind}]`,
      updatedAt: sql`now()`,
    })
    .where(eq(inboxThreads.id, thread.id));
  // Marking the thread read for the writer keeps their own reply from showing as unread.
  await markRead(tx, thread.id, input.membershipId, lastSeq);
  return { ...first, outboundIds: queued.map((q) => q.outboundId), seq: thread.nextSeq, replayed: false };
}

export async function sendReply(
  tx: Tx,
  input: { threadId: string; membershipId: string; request: SendReplyRequest; now: Date },
): Promise<ReplyResult> {
  const locked = await lockThread(tx, input.threadId);
  const { thread, channel } = locked;
  const again = await replayOf(tx, thread.id, input.request.clientKey);
  if (again) return again;

  if (channel.status !== "active") throw new AppError("channel_not_active");
  const window = windowFor(channel.kind as ChannelKind, thread.lastInboundAt, input.now);
  // `tag` is Messenger's and Instagram's longer window for a person's own reply, which this always
  // is: the message is stored with the human agent tag and the dispatcher sends it under it.
  if (window.state === "closed") throw new AppError("window_closed");

  // The send-time check (ADR-113 §4): warn, never block. The caller confirms to send anyway.
  const seen = input.request.seenSeq;
  if (seen !== undefined && !input.request.confirmedNewActivity && thread.nextSeq - 1 > seen) {
    const [newer] = await tx
      .select({ id: inboxMessages.id })
      .from(inboxMessages)
      .where(
        and(
          eq(inboxMessages.threadId, thread.id),
          gt(inboxMessages.seq, seen),
          ne(inboxMessages.authorType, "system"),
          sql`${inboxMessages.authorMemberId} is distinct from ${input.membershipId}`,
        ),
      )
      .limit(1);
    if (newer) throw new AppError("new_activity_since_open");
  }

  const uploads = await uploadsForReply(tx, {
    threadId: thread.id,
    membershipId: input.membershipId,
    ids: input.request.attachmentIds,
  });
  const payload: Record<string, Json> = window.state === "tag" ? { humanAgentTag: true } : {};
  const cycleId = await beginReply(tx, locked, input.membershipId, input.now);
  return queueReply(tx, locked, {
    cycleId,
    membershipId: input.membershipId,
    clientKey: input.request.clientKey,
    now: input.now,
    ...(input.request.replyToId ? { replyToId: input.request.replyToId } : {}),
    parts: planReply(channel.kind as ChannelKind, input.request.body, uploads).map((p) => ({
      kind: p.kind,
      body: p.body,
      payload,
      ...(p.file ? { attachmentId: p.file.id } : {}),
    })),
  });
}

export async function addNote(
  tx: Tx,
  input: { threadId: string; membershipId: string; body: string; mentions: string[] },
): Promise<{ id: string }> {
  const [thread] = await tx
    .select({ id: inboxThreads.id })
    .from(inboxThreads)
    .where(eq(inboxThreads.id, input.threadId));
  if (!thread) throw new AppError("not_found");
  const id = newId("inote");
  await tx.insert(internalNotes).values({
    id,
    workspaceId: workspaceNow,
    threadId: input.threadId,
    authorMemberId: input.membershipId,
    body: input.body,
    mentions: [...new Set(input.mentions)],
  });
  return { id };
}

export async function claimThread(tx: Tx, input: { threadId: string; membershipId: string }): Promise<CycleState> {
  const locked = await lockThread(tx, input.threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  const result = must(rules.claim(toState(locked.cycle), input.membershipId));
  const state = await applyToCycle(tx, locked, result, input.membershipId);
  if (result.change)
    await insertSystemMessage(tx, locked.thread, locked.cycle.id, "claimed", {
      event: "claim",
      memberId: input.membershipId,
    });
  return state;
}

export async function assignThread(
  tx: Tx,
  input: { threadId: string; toMembershipId: string | null; actorMembershipId: string },
): Promise<CycleState> {
  const locked = await lockThread(tx, input.threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  const result = must(rules.assign(toState(locked.cycle), input.toMembershipId));
  const state = await applyToCycle(tx, locked, result, input.actorMembershipId);
  await insertSystemMessage(tx, locked.thread, locked.cycle.id, input.toMembershipId ? "assigned" : "released", {
    event: result.change?.reason ?? "assign",
    memberId: input.toMembershipId,
  });
  return state;
}

export async function setThreadPending(tx: Tx, threadId: string, actor: string): Promise<CycleState> {
  const locked = await lockThread(tx, threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  return applyToCycle(tx, locked, must(rules.setPending(toState(locked.cycle))), actor);
}

export async function snoozeThread(
  tx: Tx,
  input: { threadId: string; actor: string; request: SnoozeRequest; now: Date },
): Promise<CycleState> {
  const locked = await lockThread(tx, input.threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  const result = must(
    rules.snooze(
      toState(locked.cycle),
      {
        ...(input.request.until ? { until: new Date(input.request.until) } : {}),
        untilReply: input.request.untilReply,
      },
      input.now,
    ),
  );
  return applyToCycle(tx, locked, result, input.actor);
}

/** The snooze timer fired for a cycle. Idempotent: a cycle no longer snoozed is left alone. */
export async function wakeThread(tx: Tx, cycleId: string): Promise<boolean> {
  const [cycle] = await tx.select().from(threadCycles).where(eq(threadCycles.id, cycleId)).for("update");
  if (!cycle || cycle.status !== "snoozed") return false;
  const result = rules.wake(toState(cycle));
  if (!result.ok) return false;
  await tx
    .update(threadCycles)
    .set({ ...stateColumns(result.cycle), updatedAt: sql`now()` })
    .where(eq(threadCycles.id, cycleId));
  return true;
}

export async function resolveThread(
  tx: Tx,
  input: {
    threadId: string;
    actor: string | null;
    category: ClosingCategory;
    summary?: string;
    summaryRequired: boolean;
    now: Date;
  },
): Promise<CycleState> {
  const locked = await lockThread(tx, input.threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  const result = must(
    rules.resolve(toState(locked.cycle), {
      category: input.category,
      ...(input.summary ? { summary: input.summary } : {}),
      summaryRequired: input.summaryRequired,
    }),
  );
  const state = await applyToCycle(
    tx,
    locked,
    result,
    input.actor,
    {
      resolvedAt: input.now,
      resolvedByMemberId: input.actor,
      resolvedBySystem: input.actor === null,
      closingCategory: input.category,
      closingSummary: input.summary?.trim() || null,
    },
    input.now,
  );
  await insertSystemMessage(tx, locked.thread, locked.cycle.id, "resolved", {
    event: "resolve",
    category: input.category,
  });
  return state;
}

/** Resume AI (explicit, audited). Returns whether the thread has an agent conversation to release. */
export async function resumeAi(tx: Tx, input: { threadId: string; actor: string }): Promise<Locked> {
  const locked = await lockThread(tx, input.threadId);
  if (!locked.cycle) throw new AppError("cycle_resolved");
  const result = must(rules.resumeAi(toState(locked.cycle), hasAgentOn(locked.channel)));
  await applyToCycle(tx, locked, result, input.actor);
  await insertSystemMessage(tx, locked.thread, locked.cycle.id, "ai_resumed", {
    event: "resume_ai",
    memberId: input.actor,
  });
  return locked;
}

export async function markRead(tx: Tx, threadId: string, membershipId: string, seq: number): Promise<void> {
  await tx
    .insert(threadReadStates)
    .values({ threadId, memberId: membershipId, workspaceId: workspaceNow, lastReadSeq: seq })
    .onConflictDoUpdate({
      target: [threadReadStates.threadId, threadReadStates.memberId],
      set: {
        lastReadSeq: sql`greatest(${threadReadStates.lastReadSeq}, excluded.last_read_seq)`,
        updatedAt: sql`now()`,
      },
    });
}

/**
 * A member links the thread's customer to a contact. Never automatic on a name (ADR-113 §5); the
 * identity then carries the contact for every later message.
 */
export async function linkIdentityToContact(tx: Tx, threadId: string, contactId: string): Promise<void> {
  const [thread] = await tx
    .select({ identityId: inboxThreads.identityId })
    .from(inboxThreads)
    .where(eq(inboxThreads.id, threadId));
  if (!thread) throw new AppError("not_found");
  await tx
    .update(channelIdentities)
    .set({ contactId, updatedAt: sql`now()` })
    .where(eq(channelIdentities.id, thread.identityId));
}

/** The last messages of a thread since a member's seq, newest last: the note for Resume AI. */
export async function messagesSince(tx: Tx, threadId: string, afterSeq: number, limit = 20) {
  const rows = await tx
    .select({ seq: inboxMessages.seq, authorType: inboxMessages.authorType, body: inboxMessages.body })
    .from(inboxMessages)
    .where(and(eq(inboxMessages.threadId, threadId), gt(inboxMessages.seq, afterSeq)))
    .orderBy(desc(inboxMessages.seq))
    .limit(limit);
  return rows.reverse();
}

/**
 * The agent cannot answer this thread (it is not published, the workspace is blocked, or it
 * failed): the thread goes to people with a line saying why, instead of waiting in silence.
 */
export async function handOffToPeople(tx: Tx, threadId: string, reason: string): Promise<void> {
  const locked = await lockThread(tx, threadId);
  if (!locked.cycle) return;
  const result = rules.handoff(toState(locked.cycle));
  if (!result.ok) return;
  await applyToCycle(tx, locked, result, null);
  await insertSystemMessage(tx, locked.thread, locked.cycle.id, reason, { event: "handoff", reason });
}
