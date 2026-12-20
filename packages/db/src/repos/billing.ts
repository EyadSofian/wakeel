import { createHash, timingSafeEqual } from "node:crypto";
import {
  AppError,
  type BillingClaim,
  newId,
  type PlanInterval,
  PolarSubscription,
  type PolarWebhookEnvelope,
  polarIntentId,
  polarInterval,
  polarPlanPriceId,
  polarSubscriptionState,
  polarWorkspaceId,
  type SubscriptionStatus,
  type WorkspaceBilling,
} from "@wakeel/contracts";
import { and, asc, desc, eq, isNull, ne } from "drizzle-orm";
import type { PlatformDb, Tx } from "../client";
import { billingEvents, checkoutIntents, planPrices, plans, subscriptions } from "../schema/back-office";
import { workspaces } from "../schema/platform";
import { pgError } from "./errors";

/**
 * Paying through Polar (ADR-106): the plan price a checkout sells, and the reducer that turns
 * Polar's signed subscription webhooks into the workspace's row in `subscriptions` (ADR-098 §4).
 *
 * `subscriptions` and `billing_events` are platform tables. The webhook route is the only writer of
 * `billing_events` and of `provider = 'polar'` subscription rows.
 */

type Db = PlatformDb;

/** A published, public plan price that can be bought online. */
export interface PriceForSale {
  planPriceId: string;
  planKey: string;
  planVersion: number;
  interval: PlanInterval;
  amountCents: number;
  currency: string;
}

/**
 * The price a checkout for (planKey, interval) sells today: the published version's, public, with
 * an amount. A retired or unknown key is `plan_not_on_sale`; a contact-sales or private plan is
 * `plan_not_for_sale_online`.
 */
export async function priceForSale(db: Db, planKey: string, interval: PlanInterval): Promise<PriceForSale> {
  const [row] = await db
    .select({
      planPriceId: planPrices.id,
      planKey: plans.key,
      planVersion: plans.version,
      isPublic: plans.isPublic,
      amountCents: planPrices.amountCents,
      currency: planPrices.currency,
      isContactSales: planPrices.isContactSales,
    })
    .from(plans)
    .leftJoin(planPrices, and(eq(planPrices.planId, plans.id), eq(planPrices.interval, interval)))
    .where(and(eq(plans.key, planKey), eq(plans.status, "published")))
    .limit(1);
  if (row === undefined) throw new AppError("plan_not_on_sale", { key: planKey });
  if (
    !row.isPublic ||
    row.planPriceId === null ||
    row.isContactSales === true ||
    row.amountCents === null ||
    row.amountCents <= 0 ||
    row.currency === null
  ) {
    throw new AppError("plan_not_for_sale_online", { key: planKey });
  }
  return {
    planPriceId: row.planPriceId,
    planKey: row.planKey,
    planVersion: row.planVersion,
    interval,
    amountCents: row.amountCents,
    currency: row.currency,
  };
}

/** Any version's price by id, retired ones included: an existing subscription keeps what it bought. */
async function priceById(
  tx: Db,
  id: string,
): Promise<{ planKey: string; planVersion: number; interval: PlanInterval } | undefined> {
  const [row] = await tx
    .select({ planKey: plans.key, planVersion: plans.version, interval: planPrices.interval })
    .from(planPrices)
    .innerJoin(plans, eq(plans.id, planPrices.planId))
    .where(eq(planPrices.id, id))
    .limit(1);
  return row ? { ...row, interval: row.interval as PlanInterval } : undefined;
}

/** The workspace's live subscription as the Studio shows it. `configured` is the caller's to fill. */
export async function workspaceBilling(db: Db, workspaceId: string): Promise<WorkspaceBilling["subscription"]> {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerKind, "workspace"),
        eq(subscriptions.ownerId, workspaceId),
        ne(subscriptions.status, "cancelled"),
      ),
    )
    .limit(1);
  if (row === undefined) return null;
  return {
    planKey: row.planKey,
    planVersion: row.planVersion,
    interval: row.interval as PlanInterval,
    status: row.status as SubscriptionStatus,
    provider: row.provider === "polar" ? "polar" : null,
    currentPeriodEnd: row.currentPeriodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  };
}

/**
 * The workspace's Polar customer, from its newest subscription paid through Polar: `customerId` when
 * Polar reported it, else only that one exists (the workspace id is then Polar's external id).
 * Undefined when the workspace has never paid through Polar.
 */
export async function polarCustomerOf(db: Db, workspaceId: string): Promise<{ customerId: string | null } | undefined> {
  const [row] = await db
    .select({ customerId: subscriptions.providerCustomerId })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerKind, "workspace"),
        eq(subscriptions.ownerId, workspaceId),
        eq(subscriptions.provider, "polar"),
      ),
    )
    .orderBy(desc(subscriptions.createdAt))
    .limit(1);
  return row === undefined ? undefined : { customerId: row.customerId };
}

/** Whether the workspace has ever had a subscription paid through Polar, so a portal session exists. */
export async function hasPolarCustomer(db: Db, workspaceId: string): Promise<boolean> {
  return (await polarCustomerOf(db, workspaceId)) !== undefined;
}

export type BillingEventOutcome =
  /** Applied to a subscription, or recorded with nothing to apply. */
  | { outcome: "processed"; applied: "applied" | "held" | "stale" | "ignored" | "not_subscription" }
  /** Already processed under the same delivery id: Polar retried or redelivered it. */
  | { outcome: "duplicate" }
  /** Stored, not applied: `errorCode` says why. Redelivering the event from Polar retries it. */
  | { outcome: "unmatched"; errorCode: string };

export interface ReceivePolarEventInput {
  webhookId: string;
  envelope: PolarWebhookEnvelope;
  /** The verified body, stored as received. */
  payload: unknown;
  now: Date;
}

/**
 * Stores one verified Polar delivery and applies it, in one transaction, safe to run again.
 *
 * A delivery id already processed is a duplicate and changes nothing. One that failed to match is
 * stored with its error code and no `processed_at`, so redelivering it from Polar's dashboard runs it
 * again after the cause is fixed. A database failure throws: the route answers 500 and Polar retries.
 */
export async function receivePolarEvent(db: Db, input: ReceivePolarEventInput): Promise<BillingEventOutcome> {
  const { webhookId, envelope, now } = input;
  const row = {
    webhookId,
    provider: "polar",
    eventType: envelope.type,
    eventAt: envelope.timestamp,
    receivedAt: now,
    payload: input.payload,
  };
  try {
    return await db.transaction(async (tx) => {
      await tx.insert(billingEvents).values(row).onConflictDoNothing();
      const [stored] = await tx
        .select({ processedAt: billingEvents.processedAt })
        .from(billingEvents)
        .where(eq(billingEvents.webhookId, webhookId))
        .for("update");
      if (stored?.processedAt != null) return { outcome: "duplicate" } as const;

      let applied: "applied" | "held" | "stale" | "ignored" | "not_subscription" = "not_subscription";
      if (envelope.type.startsWith("subscription.")) {
        const parsed = PolarSubscription.safeParse(envelope.data);
        if (!parsed.success) throw new AppError("billing_event_unmatched");
        applied = await applyPolarSubscription(tx, parsed.data, now);
      }
      await tx
        .update(billingEvents)
        .set({ processedAt: now, errorCode: null })
        .where(eq(billingEvents.webhookId, webhookId));
      return { outcome: "processed", applied } as const;
    });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    // The transaction rolled back, the event row with it. Keep the delivery and why it failed.
    await db
      .insert(billingEvents)
      .values({ ...row, errorCode: error.code })
      .onConflictDoUpdate({ target: billingEvents.webhookId, set: { errorCode: error.code } });
    return { outcome: "unmatched", errorCode: error.code };
  }
}

const ENDED_REASON = "Ended in Polar.";
const PAUSED_REASON = "Paused in Polar.";
const REPLACED_REASON = "Replaced by a subscription paid through Polar.";

/**
 * The reducer (ADR-106 §4). Writes the whole state of one Polar subscription, only if it is newer
 * than what the row holds, so duplicated and reordered deliveries are harmless.
 */
async function applyPolarSubscription(
  tx: Tx,
  sub: PolarSubscription,
  now: Date,
  /** Set by a claim: the workspace the buyer chose for a pay-first purchase. */
  claimedFor?: string,
): Promise<"applied" | "held" | "stale" | "ignored"> {
  const modifiedAt = sub.modified_at ?? sub.created_at;
  const [existing] = await tx
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.provider, "polar"), eq(subscriptions.providerSubscriptionId, sub.id)))
    .for("update");
  if (existing?.providerModifiedAt != null && existing.providerModifiedAt.getTime() >= modifiedAt.getTime()) {
    return "stale";
  }

  const state = polarSubscriptionState(sub);
  if (state.kind === "ignore") return "ignored";

  // Which workspace: the claim's choice, else Polar's external id (set by an in-Studio checkout or by
  // linking after a claim), else the row this subscription already has (renewals of a pay-first
  // purchase), else a pay-first intent, which holds the state until the buyer claims it.
  let workspaceId = claimedFor ?? polarWorkspaceId(sub) ?? existing?.ownerId;
  if (workspaceId === undefined) {
    const intentId = polarIntentId(sub);
    if (intentId !== undefined) {
      const held = await holdOnIntent(tx, intentId, sub, modifiedAt, now);
      if (held.kind === "held") return "held";
      if (held.kind === "claimed") workspaceId = held.workspaceId;
    }
  }
  if (workspaceId === undefined || (existing !== undefined && existing.ownerId !== workspaceId)) {
    throw new AppError("billing_event_unmatched");
  }
  const [workspace] = await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (workspace === undefined) throw new AppError("billing_event_unmatched");

  const priceId = polarPlanPriceId(sub);
  const price = priceId === undefined ? undefined : await priceById(tx, priceId);
  if (price === undefined || polarInterval(price.interval) !== sub.recurring_interval) {
    throw new AppError("billing_event_unmatched");
  }

  const { status } = state;
  const fields = {
    planKey: price.planKey,
    planVersion: price.planVersion,
    interval: price.interval,
    status,
    currentPeriodStart: state.currentPeriodStart,
    currentPeriodEnd: state.currentPeriodEnd,
    cancelAtPeriodEnd: state.cancelAtPeriodEnd,
    providerModifiedAt: modifiedAt,
    providerCustomerId: sub.customer.id,
    suspendedAt: status === "suspended" ? (existing?.suspendedAt ?? now) : null,
    suspendedBy: null,
    suspendedReason: status === "suspended" ? PAUSED_REASON : null,
    cancelledAt: status === "cancelled" ? (existing?.cancelledAt ?? now) : null,
    cancelledBy: null,
    cancelledReason: status === "cancelled" ? ENDED_REASON : null,
    updatedAt: now,
  };

  const wasLive = existing !== undefined && existing.status !== "cancelled";
  if (existing !== undefined) {
    await tx
      .update(subscriptions)
      .set({ ...fields, revision: existing.revision + 1 })
      .where(eq(subscriptions.id, existing.id));
  } else {
    if (status !== "cancelled") await replaceManualSubscription(tx, workspaceId, now);
    try {
      await tx.insert(subscriptions).values({
        ...fields,
        id: newId("sub"),
        ownerKind: "workspace",
        ownerId: workspaceId,
        provider: "polar",
        providerSubscriptionId: sub.id,
        createdBy: null,
        createdAt: now,
      });
    } catch (error) {
      // A second paid subscription for the same workspace. Never stack two charges silently.
      if (pgError(error)?.code === "23505") throw new AppError("billing_subscription_active", {}, { cause: error });
      throw error;
    }
  }

  // `workspaces.plan` is a cache of the live subscription (ADR-078 §6).
  if (status !== "cancelled") await setCachedPlan(tx, workspaceId, price.planKey, now);
  else if (wasLive) await setCachedPlan(tx, workspaceId, "free", now);
  return "applied";
}

/**
 * Holds a pay-first subscription's newest state on its intent until the buyer claims it (ADR-077 §6).
 * An intent already claimed hands back its workspace, so the caller applies the event there.
 */
async function holdOnIntent(
  tx: Tx,
  intentId: string,
  sub: PolarSubscription,
  modifiedAt: Date,
  now: Date,
): Promise<{ kind: "none" } | { kind: "held" } | { kind: "claimed"; workspaceId: string }> {
  const [intent] = await tx.select().from(checkoutIntents).where(eq(checkoutIntents.id, intentId)).for("update");
  if (intent === undefined) return { kind: "none" };
  if (intent.workspaceId !== null) return { kind: "claimed", workspaceId: intent.workspaceId };
  if (polarPlanPriceId(sub) !== intent.planPriceId) throw new AppError("billing_event_unmatched");
  if (intent.providerSubscriptionId !== null && intent.providerSubscriptionId !== sub.id) {
    throw new AppError("billing_event_unmatched");
  }
  if (intent.providerModifiedAt !== null && intent.providerModifiedAt.getTime() >= modifiedAt.getTime()) {
    return { kind: "held" };
  }
  await tx
    .update(checkoutIntents)
    .set({
      providerSubscriptionId: sub.id,
      providerCustomerId: sub.customer.id,
      providerModifiedAt: modifiedAt,
      subscriptionPayload: sub,
      paidAt: intent.paidAt ?? now,
    })
    .where(eq(checkoutIntents.id, intentId));
  return { kind: "held" };
}

// Pay-first intents ---------------------------------------------------------------------------------

/** How long an unpaid intent may still be paid and claimed. A paid one never expires: the buyer paid. */
export const CHECKOUT_INTENT_DAYS = 7;

export const hashIntentSecret = (secret: string): string => createHash("sha256").update(secret, "utf8").digest("hex");

export interface CreateCheckoutIntentInput {
  id: string;
  /** The secret's SHA-256, hex. The secret itself is never stored. */
  secretHash: string;
  price: PriceForSale;
  now: Date;
}

export async function createCheckoutIntent(db: Db, input: CreateCheckoutIntentInput): Promise<void> {
  await db.insert(checkoutIntents).values({
    id: input.id,
    secretHash: input.secretHash,
    planKey: input.price.planKey,
    planVersion: input.price.planVersion,
    interval: input.price.interval,
    planPriceId: input.price.planPriceId,
    createdAt: input.now,
    expiresAt: new Date(input.now.getTime() + CHECKOUT_INTENT_DAYS * 86_400_000),
  });
}

type IntentRow = typeof checkoutIntents.$inferSelect;

/** The intent when `secret` is its secret, else undefined. Never says which part was wrong. */
async function intentWithSecret(
  db: Db,
  intentId: string,
  secret: string,
  lock: boolean,
): Promise<IntentRow | undefined> {
  const query = db.select().from(checkoutIntents).where(eq(checkoutIntents.id, intentId));
  const [row] = lock ? await query.for("update") : await query;
  if (row === undefined) return undefined;
  const given = Buffer.from(hashIntentSecret(secret), "hex");
  const stored = Buffer.from(row.secretHash, "hex");
  return given.length === stored.length && timingSafeEqual(given, stored) ? row : undefined;
}

/** Where this browser's purchase stands, for `userId` (BillingClaim). */
export async function checkoutIntentState(
  db: Db,
  input: { intentId: string; secret: string; userId: string; now: Date },
): Promise<BillingClaim> {
  const row = await intentWithSecret(db, input.intentId, input.secret, false);
  if (row === undefined) return { state: "none" };
  const plan = { planKey: row.planKey, interval: row.interval as PlanInterval };
  if (row.workspaceId !== null) {
    return row.claimedBy === input.userId
      ? { state: "claimed", ...plan, workspaceId: row.workspaceId }
      : { state: "none" };
  }
  if (row.paidAt !== null) return { state: "ready", ...plan };
  return row.expiresAt.getTime() > input.now.getTime() ? { state: "waiting", ...plan } : { state: "none" };
}

/**
 * Gives a paid pay-first purchase to a workspace the caller owns (the route checks ownership), in one
 * transaction: the subscription row is written from the held state exactly as a webhook would, and
 * the intent is marked claimed. A second claim for the same workspace is a no-op; for another
 * workspace it is `billing_claim_taken`. Returns Polar's customer id, for linking it afterwards.
 */
export async function claimCheckoutIntent(
  db: Db,
  input: { intentId: string; secret: string; userId: string; workspaceId: string; now: Date },
): Promise<{ providerCustomerId: string | null }> {
  return db.transaction(async (tx) => {
    const row = await intentWithSecret(tx, input.intentId, input.secret, true);
    if (row === undefined) throw new AppError("billing_claim_missing");
    if (row.workspaceId !== null) {
      if (row.workspaceId === input.workspaceId) return { providerCustomerId: row.providerCustomerId };
      throw new AppError("billing_claim_taken");
    }
    if (row.paidAt === null || row.subscriptionPayload === null) throw new AppError("billing_claim_waiting");
    const sub = PolarSubscription.parse(row.subscriptionPayload);
    await applyPolarSubscription(tx, sub, input.now, input.workspaceId);
    await tx
      .update(checkoutIntents)
      .set({ claimedAt: input.now, claimedBy: input.userId, workspaceId: input.workspaceId })
      .where(eq(checkoutIntents.id, input.intentId));
    return { providerCustomerId: row.providerCustomerId };
  });
}

/**
 * A payment replaces an administrator's subscription: it is cancelled with a reason, so the history
 * shows why. A live Polar subscription is left alone and the insert after this refuses the second.
 */
async function replaceManualSubscription(tx: Tx, workspaceId: string, now: Date): Promise<void> {
  const [live] = await tx
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerKind, "workspace"),
        eq(subscriptions.ownerId, workspaceId),
        ne(subscriptions.status, "cancelled"),
      ),
    )
    .for("update");
  if (live === undefined || live.provider !== null) return;
  await tx
    .update(subscriptions)
    .set({
      status: "cancelled",
      cancelledAt: now,
      cancelledBy: null,
      cancelledReason: REPLACED_REASON,
      revision: live.revision + 1,
      updatedAt: now,
    })
    .where(eq(subscriptions.id, live.id));
}

async function setCachedPlan(tx: Tx, workspaceId: string, planKey: string, now: Date): Promise<void> {
  await tx.update(workspaces).set({ plan: planKey, updatedAt: now }).where(eq(workspaces.id, workspaceId));
}

/** For tests and the runbook: the stored delivery, without its payload. */
export async function billingEvent(
  db: Db,
  webhookId: string,
): Promise<{ eventType: string; processedAt: Date | null; errorCode: string | null } | undefined> {
  const [row] = await db
    .select({
      eventType: billingEvents.eventType,
      processedAt: billingEvents.processedAt,
      errorCode: billingEvents.errorCode,
    })
    .from(billingEvents)
    .where(eq(billingEvents.webhookId, webhookId));
  return row;
}

/**
 * Every Polar-paid subscription row, for the daily comparison with Polar (security audit F-06).
 * Cancelled rows are included so a subscription Polar still lists as running shows up as a state
 * difference rather than as a payment with no plan.
 */
export async function polarSubscriptionRows(db: Db): Promise<
  {
    providerSubscriptionId: string;
    workspaceId: string;
    status: SubscriptionStatus;
    currentPeriodEnd: Date;
    cancelAtPeriodEnd: boolean;
  }[]
> {
  const rows = await db
    .select({
      providerSubscriptionId: subscriptions.providerSubscriptionId,
      workspaceId: subscriptions.ownerId,
      status: subscriptions.status,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
    })
    .from(subscriptions)
    .where(eq(subscriptions.provider, "polar"));
  return rows.flatMap((row) =>
    row.providerSubscriptionId === null
      ? []
      : [{ ...row, providerSubscriptionId: row.providerSubscriptionId, status: row.status as SubscriptionStatus }],
  );
}

/** Stored Polar deliveries that were never applied, oldest first, without their payload. */
export async function unappliedBillingEvents(
  db: Db,
  limit = 500,
): Promise<{ webhookId: string; eventType: string; receivedAt: Date; errorCode: string | null }[]> {
  return db
    .select({
      webhookId: billingEvents.webhookId,
      eventType: billingEvents.eventType,
      receivedAt: billingEvents.receivedAt,
      errorCode: billingEvents.errorCode,
    })
    .from(billingEvents)
    .where(isNull(billingEvents.processedAt))
    .orderBy(asc(billingEvents.receivedAt))
    .limit(limit);
}
