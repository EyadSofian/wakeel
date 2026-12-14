import { z } from "zod";
import { CheckoutIntentId, HttpsUrl, PlanPriceId, WorkspaceId } from "./common";
import { PlanInterval, PlanKey } from "./plans";
import { SubscriptionStatus } from "./subscriptions";

/**
 * Paying through Polar, the merchant of record (ADR-106).
 *
 * Polar sells; Wakeelk believes only Polar's signed webhooks. A checkout is opened by the api for a
 * signed-in owner, the workspace id travels as Polar's `external_customer_id`, and the webhook
 * writes the workspace's row in `subscriptions` (ADR-098 §4). The redirect back from Polar grants
 * nothing.
 */

// Studio API --------------------------------------------------------------------------------------

export const BillingCheckoutRequest = z.object({ planKey: PlanKey, interval: PlanInterval });
export type BillingCheckoutRequest = z.infer<typeof BillingCheckoutRequest>;

/** Where to send the browser: Polar's hosted checkout or customer portal. */
export const BillingRedirect = z.object({ url: HttpsUrl });
export type BillingRedirect = z.infer<typeof BillingRedirect>;

export const BillingProvider = z.enum(["polar"]);
export type BillingProvider = z.infer<typeof BillingProvider>;

/** The workspace's paid state as the Studio shows it. */
export const WorkspaceBilling = z.object({
  /** Whether this deployment can take payments at all. False: every buy button is off. */
  configured: z.boolean(),
  subscription: z
    .object({
      planKey: PlanKey,
      planVersion: z.number().int().min(1),
      interval: PlanInterval,
      status: SubscriptionStatus,
      /** null: an administrator set it in the Back Office, not a payment. */
      provider: BillingProvider.nullable(),
      currentPeriodEnd: z.coerce.date(),
      /** Paid through Polar and cancelled by the customer: it runs to the period end, then stops. */
      cancelAtPeriodEnd: z.boolean(),
    })
    .nullable(),
  /** A running demo (trial): what it grants and when it stops. Null when there is none. */
  trial: z.object({ planKey: PlanKey, endsAt: z.coerce.date() }).nullable().default(null),
});
export type WorkspaceBilling = z.infer<typeof WorkspaceBilling>;

/** Where Polar sends the buyer after paying. `{CHECKOUT_ID}` is Polar's placeholder. */
export function billingReturnUrl(studioOrigin: string, workspaceId: string, checkout: boolean): string {
  const base = `${studioOrigin}/w/${encodeURIComponent(workspaceId)}/settings/billing`;
  return checkout ? `${base}?checkout={CHECKOUT_ID}` : base;
}

// Pay first, then sign up (ADR-077 §6, ADR-106 amendment 9) ----------------------------------------

/** The cookie that holds a pay-first buyer's claim, `<intentId>.<secret>`. HttpOnly; never in a URL. */
export const CHECKOUT_INTENT_COOKIE = "wakeel_checkout";

/** Where Polar sends a buyer who paid from the pricing page. The Studio page claims the purchase. */
export function billingWelcomeUrl(studioOrigin: string): string {
  return `${studioOrigin}/billing/welcome?checkout={CHECKOUT_ID}`;
}

/**
 * Where this browser's pay-first purchase stands, for the signed-in person.
 * - `none`: no purchase in this browser, or it is not theirs to see.
 * - `waiting`: checkout opened; Polar has not yet reported a paid subscription.
 * - `ready`: paid and not yet given to a workspace. The person picks or creates one they own.
 * - `claimed`: already given to `workspaceId`.
 */
export const BillingClaim = z.discriminatedUnion("state", [
  z.object({ state: z.literal("none") }),
  z.object({ state: z.literal("waiting"), planKey: PlanKey, interval: PlanInterval }),
  z.object({ state: z.literal("ready"), planKey: PlanKey, interval: PlanInterval }),
  z.object({ state: z.literal("claimed"), planKey: PlanKey, interval: PlanInterval, workspaceId: WorkspaceId }),
]);
export type BillingClaim = z.infer<typeof BillingClaim>;

/** One payment, as the Studio's billing page lists it. Amounts in cents. */
export const BillingOrder = z.object({
  id: z.string().min(1),
  createdAt: z.coerce.date(),
  description: z.string(),
  totalAmount: z.number().int(),
  refundedAmount: z.number().int(),
  currency: z.string().min(3).max(3),
  status: z.string(),
  paid: z.boolean(),
  invoiceNumber: z.string().nullable(),
});
export type BillingOrder = z.infer<typeof BillingOrder>;

export const BillingOrderList = z.object({ orders: z.array(BillingOrder) });
export type BillingOrderList = z.infer<typeof BillingOrderList>;

// Polar's webhook payloads ------------------------------------------------------------------------

/**
 * The fields of Polar's `Subscription` (API version 2026-10) that the reducer reads. Unknown fields
 * are dropped. Field names were read from `@polar-sh/sdk` 1.6.0's types on 2026-12-14.
 */
export const PolarSubscription = z.object({
  id: z.string().min(1),
  created_at: z.coerce.date(),
  modified_at: z.coerce.date().nullable(),
  status: z.enum([
    "incomplete",
    "incomplete_expired",
    "trialing",
    "active",
    "past_due",
    "canceled",
    "unpaid",
    "paused",
    "trial_ended",
  ]),
  recurring_interval: z.string(),
  current_period_start: z.coerce.date(),
  current_period_end: z.coerce.date(),
  cancel_at_period_end: z.boolean(),
  ends_at: z.coerce.date().nullable(),
  ended_at: z.coerce.date().nullable(),
  product_id: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).default({}),
  customer: z.object({ id: z.string(), external_id: z.string().nullable().optional() }),
  product: z.object({ id: z.string(), metadata: z.record(z.string(), z.unknown()).default({}) }),
});
export type PolarSubscription = z.infer<typeof PolarSubscription>;

/** Every webhook body: `{ type, timestamp, data }`. `data` is parsed per type. */
export const PolarWebhookEnvelope = z.object({
  type: z.string().min(1).max(100),
  timestamp: z.coerce.date(),
  data: z.unknown(),
});
export type PolarWebhookEnvelope = z.infer<typeof PolarWebhookEnvelope>;

/** Subscription events. Each carries the whole subscription, so all run the same reducer. */
export const POLAR_SUBSCRIPTION_EVENTS = [
  "subscription.created",
  "subscription.updated",
  "subscription.active",
  "subscription.canceled",
  "subscription.uncanceled",
  "subscription.cycled",
  "subscription.revoked",
  "subscription.past_due",
  "subscription.paused",
  "subscription.resumed",
  "subscription.migrated",
] as const;

export const isPolarSubscriptionEvent = (type: string): boolean =>
  (POLAR_SUBSCRIPTION_EVENTS as readonly string[]).includes(type);

/** What the reducer stores for one Polar subscription, or nothing yet. */
export type PolarSubscriptionState =
  | { kind: "ignore"; reason: "not_paid_yet" }
  | {
      kind: "apply";
      status: SubscriptionStatus;
      currentPeriodStart: Date;
      currentPeriodEnd: Date;
      cancelAtPeriodEnd: boolean;
    };

/**
 * Maps a Polar subscription onto the three stored states (ADR-106 §4).
 *
 * The whole state comes from the payload, never a delta, so replaying events in any order lands on
 * the same row once the newest has been applied. The clock-derived phases (expiring, grace, lapsed)
 * stay in `subscriptionPhase`: a `past_due` subscription keeps its period end, so a card that is
 * never fixed runs into grace and then lapses exactly like an unpaid manual subscription.
 */
export function polarSubscriptionState(sub: PolarSubscription): PolarSubscriptionState {
  const period = { currentPeriodStart: sub.current_period_start, currentPeriodEnd: sub.current_period_end };
  switch (sub.status) {
    case "incomplete":
      // The first payment has not gone through. Nothing is granted until it does.
      return { kind: "ignore", reason: "not_paid_yet" };
    case "active":
    case "trialing":
    case "past_due":
      return { kind: "apply", status: "active", ...period, cancelAtPeriodEnd: sub.cancel_at_period_end };
    case "canceled":
      // Cancelled by the customer but not ended: it runs to the end of what was paid for.
      if (sub.ended_at === null) {
        return {
          kind: "apply",
          status: "active",
          currentPeriodStart: sub.current_period_start,
          currentPeriodEnd: sub.ends_at ?? sub.current_period_end,
          cancelAtPeriodEnd: true,
        };
      }
      return { kind: "apply", status: "cancelled", ...period, cancelAtPeriodEnd: false };
    case "paused":
      return { kind: "apply", status: "suspended", ...period, cancelAtPeriodEnd: sub.cancel_at_period_end };
    case "incomplete_expired":
    case "unpaid":
    case "trial_ended":
      return { kind: "apply", status: "cancelled", ...period, cancelAtPeriodEnd: false };
  }
}

/** The plan price a Polar product sells, from the metadata the product was created with. */
export function polarPlanPriceId(sub: PolarSubscription): string | undefined {
  const parsed = PlanPriceId.safeParse(sub.product.metadata["planPriceId"]);
  return parsed.success ? parsed.data : undefined;
}

/** The pay-first intent the checkout was opened for, from the metadata Polar copies to the subscription. */
export function polarIntentId(sub: PolarSubscription): string | undefined {
  const parsed = CheckoutIntentId.safeParse(sub.metadata["intentId"]);
  return parsed.success ? parsed.data : undefined;
}

/** The workspace Polar's customer stands for: the checkout set it as the external customer id. */
export function polarWorkspaceId(sub: PolarSubscription): string | undefined {
  const parsed = WorkspaceId.safeParse(sub.customer.external_id);
  return parsed.success ? parsed.data : undefined;
}

/** Polar's interval word for one of ours. */
export const polarInterval = (interval: PlanInterval): "month" | "year" => (interval === "monthly" ? "month" : "year");
