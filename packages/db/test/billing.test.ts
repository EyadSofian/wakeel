import { type AppError, type CreatePlanRequest, newId, type PolarWebhookEnvelope } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  billingEvent,
  cancelSubscription,
  changeSubscriptionPlan,
  createDatabase,
  createPlan,
  createSubscription,
  createWorkspace,
  type Database,
  extendSubscription,
  hasPolarCustomer,
  platformOverview,
  polarSubscriptionRows,
  priceForSale,
  publishPlan,
  receivePolarEvent,
  resumeSubscription,
  sql,
  suspendSubscription,
  unappliedBillingEvents,
  workspaceBilling,
} from "../src/index";

/** Paying through Polar against Postgres (ADR-106 §§3–4): the reducer, duplicates, order, matching. */

const urls = inject("db");
let db: Database;
let admin: string;
const DAY = 86_400_000;
const NOW = new Date();
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

/*
 * Plans are made once and shared: the catalogue holds at most 50 keys, and every db suite shares one
 * database, so a plan per test would crowd out the other suites' plans. Workspaces are per test.
 */
let SELL: string;
let MANUAL: string;

beforeAll(async () => {
  db = createDatabase({ url: urls.rw });
  admin = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${admin}, ${`${admin}@example.test`}, 'Admin', true)`,
  );
  SELL = await plan();
  MANUAL = await plan();
});

afterAll(async () => {
  await db?.close();
});

const planBody = (key: string, over: Partial<CreatePlanRequest> = {}): CreatePlanRequest => ({
  key,
  name: `Plan ${key}`,
  nameAr: null,
  description: "",
  descriptionAr: null,
  limits: { agents: 3, workspaces: 1, members: 2, turnsPerMonth: 100, storageBytes: 1_000 },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: true,
  sortOrder: 700,
  prices: {
    currency: "USD",
    monthly: { amountCents: 20_000, contactSales: false },
    annual: { amountCents: 228_000, contactSales: false },
  },
  ...over,
});

async function plan(over: Partial<CreatePlanRequest> = {}) {
  const key = `b_${newId("pln").slice(-10)}`;
  const draft = await createPlan(db.platform, planBody(key, over), admin, NOW);
  await publishPlan(db.platform, draft.id, draft.revision, admin, NOW);
  return key;
}

async function workspace() {
  const user = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${user}, ${`${user}@example.test`}, 'Buyer', true)`,
  );
  const { workspace } = await createWorkspace(db, {
    name: `Pay ${user.slice(-6)}`,
    slug: `p-${user.slice(-12)}`,
    ownerUserId: user,
  });
  return workspace.id;
}

async function cachedPlan(ws: string): Promise<string> {
  const r = await db.platform.execute<{ plan: string }>(sql`select plan from workspaces where id = ${ws}`);
  return (r.rows[0] as { plan: string }).plan;
}

let seq = 0;
/** A Polar subscription webhook body for `ws` buying `planPriceId`. */
function event(
  ws: string | null,
  planPriceId: string,
  over: Record<string, unknown> = {},
  type = "subscription.active",
): { webhookId: string; envelope: PolarWebhookEnvelope; payload: unknown } {
  const data = {
    id: "polar-sub-1",
    created_at: at(-1).toISOString(),
    modified_at: NOW.toISOString(),
    status: "active",
    recurring_interval: "month",
    current_period_start: NOW.toISOString(),
    current_period_end: at(30).toISOString(),
    cancel_at_period_end: false,
    ends_at: null,
    ended_at: null,
    product_id: "prod-1",
    metadata: {},
    customer: { id: "cus-1", external_id: ws, email: "buyer@example.test" },
    product: { id: "prod-1", metadata: { planPriceId } },
    ...over,
  };
  const payload = { type, timestamp: NOW.toISOString(), data };
  return {
    webhookId: `msg_${++seq}_${newId("evt").slice(-8)}`,
    envelope: { type, timestamp: NOW, data },
    payload,
  };
}

const receive = (e: ReturnType<typeof event>, now = NOW) => receivePolarEvent(db.platform, { ...e, now });

describe("priceForSale", () => {
  test("sells the published version's price for the interval", async () => {
    const key = SELL;
    const price = await priceForSale(db.platform, key, "annual");
    expect(price).toMatchObject({
      planKey: key,
      planVersion: 1,
      interval: "annual",
      amountCents: 228_000,
      currency: "USD",
    });
    expect(price.planPriceId).toMatch(/^ppr_/);
  });

  test("refuses unknown, private and contact-sales plans", async () => {
    const code = (p: Promise<unknown>) =>
      p.then(
        () => "resolved",
        (e: unknown) => (e as AppError).code,
      );
    expect(await code(priceForSale(db.platform, "b_nosuchplan", "monthly"))).toBe("plan_not_on_sale");
    const hidden = await plan({ isPublic: false });
    expect(await code(priceForSale(db.platform, hidden, "monthly"))).toBe("plan_not_for_sale_online");
    const monthlyOnly = await plan({
      prices: { currency: "USD", monthly: { amountCents: 100, contactSales: false }, annual: null },
    });
    expect(await code(priceForSale(db.platform, monthlyOnly, "annual"))).toBe("plan_not_for_sale_online");
  });
});

describe("receivePolarEvent", () => {
  test("an active subscription puts the workspace on the plan, once", async () => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    const e = event(ws, planPriceId, { id: `sub-${ws}` });

    expect(await receive(e)).toEqual({ outcome: "processed", applied: "applied" });
    expect(await workspaceBilling(db.platform, ws)).toMatchObject({
      planKey: key,
      planVersion: 1,
      interval: "monthly",
      status: "active",
      provider: "polar",
      cancelAtPeriodEnd: false,
    });
    expect(await cachedPlan(ws)).toBe(key);
    expect(await hasPolarCustomer(db.platform, ws)).toBe(true);

    // Polar retries and redelivers with the same id: nothing happens twice.
    expect(await receive(e)).toEqual({ outcome: "duplicate" });
    const rows = await db.platform.execute(sql`select count(*)::int as n from subscriptions where owner_id = ${ws}`);
    expect((rows.rows[0] as { n: number }).n).toBe(1);
    expect(await billingEvent(db.platform, e.webhookId)).toMatchObject({ errorCode: null });
  });

  test("an older event arriving late changes nothing", async () => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    const id = `sub-${ws}`;
    const newer = event(ws, planPriceId, { id, cancel_at_period_end: true, modified_at: at(0.5).toISOString() });
    const older = event(ws, planPriceId, { id, cancel_at_period_end: false, modified_at: NOW.toISOString() });

    expect(await receive(newer)).toEqual({ outcome: "processed", applied: "applied" });
    expect(await receive(older)).toEqual({ outcome: "processed", applied: "stale" });
    expect((await workspaceBilling(db.platform, ws))?.cancelAtPeriodEnd).toBe(true);
  });

  test("cancelled at the period end keeps the plan; revoked ends it and returns the workspace to free", async () => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    const id = `sub-${ws}`;
    await receive(event(ws, planPriceId, { id, modified_at: at(-0.2).toISOString() }));
    await receive(
      event(
        ws,
        planPriceId,
        { id, cancel_at_period_end: true, modified_at: at(-0.1).toISOString() },
        "subscription.canceled",
      ),
    );
    expect(await workspaceBilling(db.platform, ws)).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    expect(await cachedPlan(ws)).toBe(key);

    await receive(
      event(
        ws,
        planPriceId,
        { id, status: "canceled", ended_at: NOW.toISOString(), modified_at: NOW.toISOString() },
        "subscription.revoked",
      ),
    );
    expect(await workspaceBilling(db.platform, ws)).toBeNull();
    expect(await cachedPlan(ws)).toBe("free");
  });

  test("a payment replaces an administrator's subscription, with a reason", async () => {
    const key = SELL;
    const manualKey = MANUAL;
    const ws = await workspace();
    await createSubscription(db.platform, {
      workspaceId: ws,
      planKey: manualKey,
      interval: "monthly",
      periodEnd: at(60),
      createdBy: admin,
      now: NOW,
    });
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    expect(await receive(event(ws, planPriceId, { id: `sub-${ws}` }))).toMatchObject({ outcome: "processed" });

    expect(await workspaceBilling(db.platform, ws)).toMatchObject({ planKey: key, provider: "polar" });
    const old = await db.platform.execute<{ status: string; cancelled_reason: string }>(
      sql`select status, cancelled_reason from subscriptions where owner_id = ${ws} and provider is null`,
    );
    expect(old.rows[0]).toEqual({
      status: "cancelled",
      cancelled_reason: "Replaced by a subscription paid through Polar.",
    });
  });

  test("a second paid subscription for the same workspace is stored, not applied", async () => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    await receive(event(ws, planPriceId, { id: `sub-a-${ws}` }));
    const second = event(ws, planPriceId, { id: `sub-b-${ws}` });
    expect(await receive(second)).toEqual({ outcome: "unmatched", errorCode: "billing_subscription_active" });
    expect(await billingEvent(db.platform, second.webhookId)).toMatchObject({
      processedAt: null,
      errorCode: "billing_subscription_active",
    });
  });

  test.each([
    ["no external customer id", (ws: string, ppr: string) => event(null, ppr, { id: `x1-${ws}` })],
    ["a workspace that does not exist", (_ws: string, ppr: string) => event(newId("ws"), ppr, { id: "x2" })],
    ["a product without a plan price", (ws: string) => event(ws, "not-a-price", { id: `x3-${ws}` })],
    [
      "a product for another interval",
      (ws: string, ppr: string) => event(ws, ppr, { id: `x4-${ws}`, recurring_interval: "year" }),
    ],
    [
      "a body that is not a subscription",
      (ws: string, ppr: string) => event(ws, ppr, { id: `x5-${ws}`, status: "weird" }),
    ],
  ])("%s is stored and left for a person, and a redelivery retries it", async (_name, make) => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    const e = make(ws, planPriceId);
    expect(await receive(e)).toEqual({ outcome: "unmatched", errorCode: "billing_event_unmatched" });
    expect(await workspaceBilling(db.platform, ws)).toBeNull();
    // Redelivery under the same id runs it again rather than calling it a duplicate.
    expect(await receive(e)).toEqual({ outcome: "unmatched", errorCode: "billing_event_unmatched" });
  });

  test("an incomplete first payment grants nothing; other event types are only recorded", async () => {
    const key = SELL;
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, key, "monthly");
    expect(
      await receive(event(ws, planPriceId, { id: `inc-${ws}`, status: "incomplete" }, "subscription.created")),
    ).toEqual({ outcome: "processed", applied: "ignored" });
    expect(await workspaceBilling(db.platform, ws)).toBeNull();
    const order = event(ws, planPriceId, {}, "order.paid");
    expect(await receive(order)).toEqual({ outcome: "processed", applied: "not_subscription" });
  });
});

describe("reads for the daily comparison with Polar (F-06)", () => {
  test("lists Polar-paid rows with their state, and deliveries that were not applied, without payloads", async () => {
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, SELL, "monthly");
    await receive(event(ws, planPriceId, { id: `rec-${ws}` }));
    const failed = event(newId("ws"), planPriceId, { id: `rec-x-${ws}` });
    await receive(failed);

    const rows = await polarSubscriptionRows(db.platform);
    expect(rows.find((r) => r.providerSubscriptionId === `rec-${ws}`)).toMatchObject({
      workspaceId: ws,
      status: "active",
      cancelAtPeriodEnd: false,
    });
    const pending = await unappliedBillingEvents(db.platform);
    const mine = pending.find((e) => e.webhookId === failed.webhookId);
    expect(mine).toEqual({
      webhookId: failed.webhookId,
      eventType: "subscription.active",
      receivedAt: expect.any(Date),
      errorCode: "billing_event_unmatched",
    });
  });
});

describe("a subscription paid through Polar in the Back Office", () => {
  test("plan, period and cancellation stay with Polar; suspend and resume work; it is counted as paid", async () => {
    const ws = await workspace();
    const { planPriceId } = await priceForSale(db.platform, SELL, "monthly");
    await receive(event(ws, planPriceId, { id: `guard-${ws}` }));
    const row = await db.platform.execute<{ id: string; revision: number }>(
      sql`select id, revision from subscriptions where owner_id = ${ws} and provider = 'polar'`,
    );
    const { id } = row.rows[0] as { id: string; revision: number };
    const code = (p: Promise<unknown>) =>
      p.then(
        () => "resolved",
        (e: unknown) => (e as AppError).code,
      );
    const before = (await platformOverview(db.platform)).paidSubscriptions;
    expect(before).toBeGreaterThan(0);

    expect(await code(changeSubscriptionPlan(db.platform, { id, revision: 1, planKey: MANUAL, now: NOW }))).toBe(
      "subscription_paid_through_polar",
    );
    expect(await code(extendSubscription(db.platform, { id, revision: 1, days: 10, now: NOW }))).toBe(
      "subscription_paid_through_polar",
    );
    expect(
      await code(
        cancelSubscription(db.platform, { id, revision: 1, by: admin, reason: "Testing the guard", now: NOW }),
      ),
    ).toBe("subscription_paid_through_polar");

    const suspended = await suspendSubscription(db.platform, {
      id,
      revision: 1,
      by: admin,
      reason: "Abuse review",
      now: NOW,
    });
    expect(suspended.after.status).toBe("suspended");
    const resumed = await resumeSubscription(db.platform, { id, revision: 2, now: NOW });
    expect(resumed.after.status).toBe("active");
  });
});
