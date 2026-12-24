import { AppError, type ChannelKind, type ConsentState, type DeliveryState } from "@wakeel/contracts";
import {
  channelIdentities,
  contacts,
  files,
  inboxAttachments,
  inboxChannels,
  inboxMessages,
  inboxThreads,
  outboundMessages,
  type Tx,
  threadCycles,
} from "@wakeel/db";
import { and, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { windowFor } from "../capabilities";
import { advanceDelivery, type CancelCode, retryDelaySeconds, revalidateSend, type SendContext } from "../delivery";
import { earlierParts } from "../files";

/**
 * The outbound lifecycle (ADR-114 §4). A worker leases one row, loads everything the driver needs,
 * re-validates, sends, and records exactly one outcome fenced by the lease epoch. A crashed worker's
 * lease expires and the row is picked up again; a send the provider already accepted is never
 * retried by us: a timeout is `unknown`, and only a person confirms a second attempt.
 */

export interface DueSend {
  outbound: typeof outboundMessages.$inferSelect;
  message: typeof inboxMessages.$inferSelect;
  channel: typeof inboxChannels.$inferSelect;
  thread: typeof inboxThreads.$inferSelect;
  identity: typeof channelIdentities.$inferSelect;
  /** The stored file this message carries; a message carries at most one (ADR-133 §2). */
  file: { key: string; name: string; mime: string } | null;
  /** Null when no cycle is live: only a member's explicit reply can be sent then. */
  cycle: typeof threadCycles.$inferSelect | undefined;
  consent: ConsentState;
  epoch: number;
}

export async function leaseOutbound(
  tx: Tx,
  outboundId: string,
  owner: string,
  now: Date,
  leaseSeconds = 60,
): Promise<DueSend | null> {
  const [row] = await tx.select().from(outboundMessages).where(eq(outboundMessages.id, outboundId)).for("update");
  if (!row) return null;
  if (row.state !== "queued" && row.state !== "sending") return null;
  if (row.nextAttemptAt > now) return null;
  if (row.leaseUntil && row.leaseUntil > now) return null;
  // Parts of one reply leave in order: this one waits, and the sweep comes back for it.
  const before = earlierParts(row.clientKey);
  if (before.length > 0) {
    const [waiting] = await tx
      .select({ id: outboundMessages.id })
      .from(outboundMessages)
      .where(
        and(
          eq(outboundMessages.threadId, row.threadId),
          inArray(outboundMessages.clientKey, before),
          inArray(outboundMessages.state, ["queued", "sending"]),
        ),
      )
      .limit(1);
    if (waiting) return null;
  }

  const [leased] = await tx
    .update(outboundMessages)
    .set({
      state: "sending",
      leaseOwner: owner,
      leaseUntil: new Date(now.getTime() + leaseSeconds * 1000),
      leaseEpoch: sql`${outboundMessages.leaseEpoch} + 1`,
      attempts: sql`${outboundMessages.attempts} + 1`,
      updatedAt: sql`now()`,
    })
    .where(eq(outboundMessages.id, outboundId))
    .returning();
  if (!leased) return null;

  const [message] = await tx.select().from(inboxMessages).where(eq(inboxMessages.id, leased.messageId));
  const [channel] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, leased.channelId));
  const [thread] = await tx.select().from(inboxThreads).where(eq(inboxThreads.id, leased.threadId));
  if (!message || !channel || !thread) return null;
  const [identity] = await tx.select().from(channelIdentities).where(eq(channelIdentities.id, thread.identityId));
  if (!identity) return null;
  const [file] = await tx
    .select({ key: files.key, name: files.name, mime: files.mime })
    .from(inboxAttachments)
    .innerJoin(files, eq(files.id, inboxAttachments.fileId))
    .where(and(eq(inboxAttachments.messageId, message.id), eq(inboxAttachments.status, "stored")))
    .limit(1);
  const [cycle] = message.cycleId
    ? await tx.select().from(threadCycles).where(eq(threadCycles.id, message.cycleId))
    : [undefined];
  let consent: ConsentState = "unknown";
  if (identity.contactId) {
    const [contact] = await tx
      .select({ consent: contacts.consent })
      .from(contacts)
      .where(eq(contacts.id, identity.contactId));
    const state = (contact?.consent as Record<string, string> | undefined)?.[channel.kind];
    if (state === "granted" || state === "opted_out") consent = state;
  }
  return {
    outbound: leased,
    message,
    channel,
    thread,
    identity,
    file: file ?? null,
    cycle,
    consent,
    epoch: leased.leaseEpoch,
  };
}

/** The dispatcher's input for `revalidateSend`, from what it just loaded and the current thread. */
export async function sendContextOf(tx: Tx, due: DueSend, now: Date): Promise<SendContext> {
  // The cycle may have moved on since the message was queued: read the thread's live one now.
  const [live] = await tx
    .select()
    .from(threadCycles)
    .where(and(eq(threadCycles.threadId, due.thread.id), ne(threadCycles.status, "resolved")))
    .orderBy(desc(threadCycles.openedAt))
    .limit(1);
  const [newer] = await tx
    .select({ id: inboxMessages.id })
    .from(inboxMessages)
    .where(
      and(
        eq(inboxMessages.threadId, due.thread.id),
        eq(inboxMessages.direction, "inbound"),
        gt(inboxMessages.seq, due.message.seq),
      ),
    )
    .limit(1);
  const window = windowFor(due.channel.kind as ChannelKind, due.thread.lastInboundAt, now);
  const payload = due.message.payload as Record<string, unknown>;
  return {
    source: due.outbound.source as SendContext["source"],
    channelActive: due.channel.status === "active",
    handler: (live?.handler ?? "unassigned") as SendContext["handler"],
    aiPaused: live?.aiPaused ?? true,
    newerInbound: newer !== undefined,
    consent: due.consent,
    window: window.state,
    isTemplate: due.message.kind === "template",
    usesAgentTag: payload["humanAgentTag"] === true,
  };
}

export type SendOutcome =
  | { kind: "sent"; providerMessageId: string | null }
  | { kind: "rejected"; code: string; detail: string }
  | { kind: "retry_later"; code: string; detail: string }
  | { kind: "unknown"; detail: string }
  | { kind: "cancelled"; code: CancelCode };

/**
 * Records one outcome, fenced by the lease epoch so a worker that lost its lease writes nothing.
 * Returns false when the lease was lost.
 */
export async function finishOutbound(
  tx: Tx,
  outboundId: string,
  epoch: number,
  outcome: SendOutcome,
  now: Date,
): Promise<boolean> {
  const [row] = await tx.select().from(outboundMessages).where(eq(outboundMessages.id, outboundId)).for("update");
  if (!row || row.leaseEpoch !== epoch) return false;
  const clear = { leaseOwner: null, leaseUntil: null, updatedAt: sql`now()` };
  switch (outcome.kind) {
    case "sent":
      await tx
        .update(outboundMessages)
        .set({
          state: advanceDelivery(row.state as DeliveryState, "sent"),
          providerMessageId: outcome.providerMessageId,
          errorCode: null,
          errorDetail: null,
          ...clear,
        })
        .where(eq(outboundMessages.id, outboundId));
      if (outcome.providerMessageId) {
        await tx
          .update(inboxMessages)
          .set({ providerMessageId: outcome.providerMessageId })
          .where(and(eq(inboxMessages.id, row.messageId), sql`${inboxMessages.providerMessageId} is null`));
      }
      break;
    case "rejected":
      await tx
        .update(outboundMessages)
        .set({ state: "failed", errorCode: outcome.code, errorDetail: outcome.detail.slice(0, 1000), ...clear })
        .where(eq(outboundMessages.id, outboundId));
      break;
    case "retry_later": {
      const delay = retryDelaySeconds(row.attempts);
      await tx
        .update(outboundMessages)
        .set(
          delay === null
            ? { state: "failed", errorCode: "retries_exhausted", errorDetail: outcome.detail.slice(0, 1000), ...clear }
            : {
                state: "queued",
                errorCode: outcome.code,
                errorDetail: outcome.detail.slice(0, 1000),
                nextAttemptAt: new Date(now.getTime() + delay * 1000),
                ...clear,
              },
        )
        .where(eq(outboundMessages.id, outboundId));
      break;
    }
    case "unknown":
      await tx
        .update(outboundMessages)
        .set({ state: "unknown", errorCode: "delivery_unknown", errorDetail: outcome.detail.slice(0, 1000), ...clear })
        .where(eq(outboundMessages.id, outboundId));
      break;
    case "cancelled":
      await tx
        .update(outboundMessages)
        .set({ state: "cancelled", errorCode: outcome.code, errorDetail: null, ...clear })
        .where(eq(outboundMessages.id, outboundId));
      break;
  }
  return true;
}

/**
 * A provider status for a message we sent (delivered, read, failed). Forward-only; an unknown
 * message id is ignored because the provider may report ones we did not send (Business App echoes).
 */
export async function applyProviderStatus(
  tx: Tx,
  input: {
    channelId: string;
    providerMessageId: string;
    state: DeliveryState;
    errorCode?: string;
    errorDetail?: string;
  },
): Promise<{ outboundId: string; threadId: string; state: DeliveryState } | null> {
  const [row] = await tx
    .select()
    .from(outboundMessages)
    .where(
      and(
        eq(outboundMessages.channelId, input.channelId),
        eq(outboundMessages.providerMessageId, input.providerMessageId),
      ),
    )
    .for("update");
  if (!row) return null;
  const next = advanceDelivery(row.state as DeliveryState, input.state);
  if (next === row.state) return { outboundId: row.id, threadId: row.threadId, state: next };
  await tx
    .update(outboundMessages)
    .set({
      state: next,
      ...(next === "failed"
        ? { errorCode: input.errorCode ?? "provider_failed", errorDetail: input.errorDetail?.slice(0, 1000) ?? null }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(outboundMessages.id, row.id));
  return { outboundId: row.id, threadId: row.threadId, state: next };
}

/** A member retries a failed send, or confirms a second attempt of one that may have been delivered. */
export async function retryOutbound(tx: Tx, outboundId: string, confirmUnknown: boolean, now: Date): Promise<void> {
  const [row] = await tx.select().from(outboundMessages).where(eq(outboundMessages.id, outboundId)).for("update");
  if (!row) throw new AppError("not_found");
  if (row.state !== "failed" && row.state !== "unknown") throw new AppError("send_not_retryable");
  if (row.state === "unknown" && !confirmUnknown) throw new AppError("send_unknown_needs_confirmation");
  await tx
    .update(outboundMessages)
    .set({
      state: "queued",
      attempts: 0,
      errorCode: null,
      errorDetail: null,
      nextAttemptAt: now,
      leaseOwner: null,
      leaseUntil: null,
      updatedAt: sql`now()`,
    })
    .where(eq(outboundMessages.id, outboundId));
}

export { revalidateSend };
