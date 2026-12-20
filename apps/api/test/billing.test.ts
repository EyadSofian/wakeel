import {
  BillingClaim,
  BillingOrderList,
  BillingRedirect,
  newId,
  PolarSubscription,
  WorkspaceBilling,
} from "@wakeel/contracts";
import { activateTrial, priceForSale, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { CreateCheckoutInput, PolarClient, PolarOrder, PolarProduct } from "../src/billing/polar";
import { reconcileOnce } from "../src/billing/reconciler";
import { signPolarWebhook } from "../src/billing/signature";
import { adminWith, customerWorkspace } from "./admin-helpers";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * Paying through Polar over HTTP (ADR-106 §§3, 5), with a fake Polar: who may open a checkout, that
 * it sells exactly the catalogue's price, that only a signed webhook grants, and the portal.
 */

const SECRET = `whsec_${Buffer.alloc(32, 3).toString("base64")}`;

/** A Polar that records what it was asked and sells the products in `products`. */
function fakePolar() {
  const products = new Map<string, PolarProduct>();
  const checkouts: CreateCheckoutInput[] = [];
  const portals: string[] = [];
  const orders: PolarOrder[] = [];
  const linked: [string, string][] = [];
  const invoices = new Map<string, string | undefined>();
  const client: PolarClient = {
    productForPlanPrice: async (planPriceId) => products.get(planPriceId),
    createCheckout: async (input) => {
      checkouts.push(input);
      return { url: `https://polar.sh/checkout/polar_c_${checkouts.length}` };
    },
    createPortalSession: async (ref) => {
      portals.push("customerId" in ref ? ref.customerId : ref.externalCustomerId);
      return { url: `https://polar.sh/wakeelk/portal?customer_session_token=t_${portals.length}` };
    },
    listOrders: async (ref) =>
      orders.filter((o) =>
        "customerId" in ref ? o.customerId === ref.customerId : o.customerExternalId === ref.externalCustomerId,
      ),
    getOrder: async (id) => orders.find((o) => o.id === id),
    invoiceUrl: async (order) => invoices.get(order.id),
    linkCustomer: async (customerId, externalId) => {
      linked.push([customerId, externalId]);
    },
    listSubscriptions: async () => ({ items: [], unreadable: [] }),
  };
  return { client, products, checkouts, portals, orders, linked, invoices };
}

const polar = fakePolar();
let stack: Stack;
let unconfigured: Stack;

beforeAll(async () => {
  [stack, unconfigured] = await Promise.all([
    startStack({ billing: { polar: polar.client, webhookSecret: SECRET } }),
    startStack({}),
  ]);
  // The seeded Starter v1 prices, sold by matching Polar products.
  for (const interval of ["monthly", "annual"] as const) {
    const price = await priceForSale(stack.db.platform, "starter", interval);
    polar.products.set(price.planPriceId, {
      id: `prod_starter_${interval}`,
      isArchived: false,
      recurringInterval: interval === "monthly" ? "month" : "year",
      metadata: { planPriceId: price.planPriceId },
      prices: [{ amountType: "fixed", priceAmount: price.amountCents, priceCurrency: "usd", isArchived: false }],
    });
  }
});

afterAll(async () => {
  await Promise.all([stack?.stop(), unconfigured?.stop()]);
});

async function memberWith(ws: string, role: "admin" | "viewer"): Promise<Browser> {
  const person = await signUp(stack.app);
  await stack.db.withWorkspace(ws, (tx) =>
    tx.execute(
      sql`insert into memberships (id, workspace_id, user_id, role) values (${newId("mem")}, ${ws}, ${person.userId}, ${role})`,
    ),
  );
  return person;
}

/** Posts a body to the webhook, signed as Polar would unless `signature` says otherwise. */
function deliver(body: unknown, opts: { id?: string; signature?: string; secret?: string } = {}) {
  const raw = JSON.stringify(body);
  const id = opts.id ?? `msg_${newId("evt").slice(-12)}`;
  const ts = Math.floor(Date.now() / 1000);
  return stack.app.inject({
    method: "POST",
    url: "/v1/billing/polar/webhook",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(ts),
      "webhook-signature": opts.signature ?? signPolarWebhook(raw, opts.secret ?? SECRET, id, ts),
    },
    payload: raw,
  });
}

async function subscriptionEvent(ws: string, interval: "monthly" | "annual", over: Record<string, unknown> = {}) {
  const price = await priceForSale(stack.db.platform, "starter", interval);
  const now = new Date();
  return {
    type: "subscription.active",
    timestamp: now.toISOString(),
    data: {
      id: `polar_sub_${ws}`,
      created_at: now.toISOString(),
      modified_at: now.toISOString(),
      status: "active",
      recurring_interval: interval === "monthly" ? "month" : "year",
      current_period_start: now.toISOString(),
      current_period_end: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
      cancel_at_period_end: false,
      ends_at: null,
      ended_at: null,
      product_id: `prod_starter_${interval}`,
      metadata: { workspaceId: ws },
      customer: { id: "cus_1", external_id: ws, email: "buyer@example.test" },
      product: { id: `prod_starter_${interval}`, metadata: { planPriceId: price.planPriceId } },
      ...over,
    },
  };
}

describe("checkout", () => {
  test("the owner gets a Polar checkout for exactly the catalogue's price, tied to the workspace", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const res = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "starter",
      interval: "annual",
    });
    expect(res.statusCode).toBe(200);
    expect(BillingRedirect.parse(res.json()).url).toMatch(/^https:\/\/polar\.sh\/checkout\//);
    expect(res.headers["cache-control"]).toBe("no-store");
    const sent = polar.checkouts.at(-1);
    expect(sent).toMatchObject({
      productId: "prod_starter_annual",
      externalCustomerId: workspaceId,
      customerEmail: owner.email,
      metadata: { workspaceId, planKey: "starter", planVersion: 1, interval: "annual", userId: owner.userId },
      successUrl: `${STUDIO}/w/${workspaceId}/settings/billing?checkout={CHECKOUT_ID}`,
      returnUrl: `${STUDIO}/w/${workspaceId}/settings/billing`,
    });
  });

  test("admins and viewers cannot open one; outsiders cannot see the workspace", async () => {
    const { workspaceId } = await customerWorkspace(stack);
    const before = polar.checkouts.length;
    for (const role of ["admin", "viewer"] as const) {
      const member = await memberWith(workspaceId, role);
      const res = await member.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
        planKey: "starter",
        interval: "monthly",
      });
      expect(res.statusCode, role).toBe(403);
      // Any member may read what the workspace pays for.
      expect((await member.get(`/v1/workspaces/${workspaceId}/billing`)).statusCode).toBe(200);
    }
    const outsider = await signUp(stack.app);
    const res = await outsider.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "starter",
      interval: "monthly",
    });
    expect(res.statusCode).toBe(404);
    expect(polar.checkouts.length).toBe(before);
  });

  test("a plan Polar does not sell at our price is refused, not charged differently", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const price = await priceForSale(stack.db.platform, "starter", "monthly");
    const real = polar.products.get(price.planPriceId) as PolarProduct;
    polar.products.set(price.planPriceId, {
      ...real,
      prices: [{ amountType: "fixed", priceAmount: 19_900, priceCurrency: "usd", isArchived: false }],
    });
    try {
      const res = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
        planKey: "starter",
        interval: "monthly",
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().code).toBe("plan_not_for_sale_online");
    } finally {
      polar.products.set(price.planPriceId, real);
    }
    // Business has no Polar product in this fake at all.
    const missing = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "business",
      interval: "monthly",
    });
    expect(missing.json().code).toBe("plan_not_for_sale_online");
  });

  test("a deployment without Polar says payments are not available", async () => {
    const { owner, workspaceId } = await customerWorkspace(unconfigured);
    const res = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "starter",
      interval: "monthly",
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("billing_not_configured");
    const read = WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json());
    expect(read).toEqual({ configured: false, subscription: null, trial: null });
  });
});

describe("demo", () => {
  test("a running demo is part of the workspace's billing, for every member to see", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    await stack.db.withWorkspace(workspaceId, (tx) =>
      activateTrial(tx, {
        planKey: "business",
        seconds: 48 * 3600,
        createdBy: owner.userId,
        subjects: [{ kind: "user", subject: owner.userId }],
      }),
    );
    const billing = WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json());
    expect(billing.subscription).toBeNull();
    expect(billing.trial?.planKey).toBe("business");
    expect(billing.trial?.endsAt.getTime()).toBeGreaterThan(Date.now() + 47 * 3600_000);
  });
});

describe("webhook", () => {
  test("only a signed event grants, and the workspace then shows the paid plan", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const body = await subscriptionEvent(workspaceId, "monthly");

    for (const forged of [
      deliver(body, { signature: "v1,AAAA" }),
      deliver(body, { secret: `whsec_${Buffer.alloc(32, 9).toString("base64")}` }),
    ]) {
      const res = await forged;
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe("billing_webhook_invalid");
    }
    expect(WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json()).subscription).toBe(
      null,
    );

    const ok = await deliver(body, { id: `msg_grant_${workspaceId}` });
    expect(ok.statusCode).toBe(200);
    const again = await deliver(body, { id: `msg_grant_${workspaceId}` });
    expect(again.statusCode).toBe(200);

    const billing = WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json());
    expect(billing).toMatchObject({
      configured: true,
      subscription: { planKey: "starter", interval: "monthly", status: "active", provider: "polar" },
    });

    // Paid: a second checkout would charge twice, so it is refused and the portal is offered.
    const second = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "starter",
      interval: "annual",
    });
    expect(second.json().code).toBe("billing_subscription_active");
    const portal = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/portal`);
    expect(portal.statusCode).toBe(200);
    expect(BillingRedirect.parse(portal.json()).url).toMatch(/^https:\/\/polar\.sh\//);
    // The portal finds the customer by the id Polar reported with the subscription.
    expect(polar.portals.at(-1)).toBe("cus_1");
  });

  test("after a paid subscription ends, the owner can buy again", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const started = new Date(Date.now() - 60_000).toISOString();
    expect((await deliver(await subscriptionEvent(workspaceId, "monthly", { modified_at: started }))).statusCode).toBe(
      200,
    );
    const ended = await subscriptionEvent(workspaceId, "monthly", {
      status: "canceled",
      ended_at: new Date().toISOString(),
      modified_at: new Date().toISOString(),
    });
    expect((await deliver({ ...ended, type: "subscription.revoked" })).statusCode).toBe(200);

    const billing = WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json());
    expect(billing.subscription).toBeNull();
    const again = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, {
      planKey: "starter",
      interval: "monthly",
    });
    expect(again.statusCode).toBe(200);
  });

  test("an event that matches no workspace is accepted, stored and not applied", async () => {
    const body = await subscriptionEvent(newId("ws"), "monthly");
    const res = await deliver(body);
    expect(res.statusCode).toBe(202);
  });

  test("a body that is not Polar's envelope is refused after the signature passes", async () => {
    const res = await deliver({ hello: "world" });
    expect(res.statusCode).toBe(400);
  });
});

describe("portal", () => {
  test("is refused before the workspace has paid through Polar", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const res = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/portal`);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("billing_no_customer");
  });
});

describe("the JSON parser elsewhere is untouched", () => {
  test("a normal JSON route still parses its body", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    const res = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/checkout`, { planKey: "Not A Key" });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("validation_failed");
  });
});

// Pay first, then sign up (ADR-077 §6) -------------------------------------------------------------

const COOKIE = "wakeel_checkout";

/** The intent cookie the api set, as `name=value`. */
function intentCookieFrom(setCookie: unknown): string {
  const all = Array.isArray(setCookie) ? setCookie : [String(setCookie)];
  const found = all.find((c: string) => c.startsWith(`${COOKIE}=`)) as string | undefined;
  if (found === undefined) throw new Error("no intent cookie");
  return found.split(";")[0] as string;
}

/** A request as `browser`, plus the intent cookie. */
function withIntent(browser: Browser, intent: string, method: "GET" | "POST", url: string, body?: unknown) {
  return stack.app.inject({
    method,
    url,
    headers: {
      cookie: [browser.cookie, intent].filter(Boolean).join("; "),
      origin: STUDIO,
      ...(method === "POST" ? { "x-csrf-token": browser.csrf } : {}),
    },
    ...(body === undefined ? {} : { payload: body as object }),
  });
}

async function openPayFirst(): Promise<{ intent: string; intentId: string }> {
  const res = await stack.app.inject({
    method: "POST",
    url: "/v1/billing/checkout-intents",
    headers: { origin: STUDIO, "content-type": "application/json" },
    payload: { planKey: "starter", interval: "monthly" },
  });
  expect(res.statusCode).toBe(200);
  const intent = intentCookieFrom(res.headers["set-cookie"]);
  return { intent, intentId: String(polar.checkouts.at(-1)?.metadata["intentId"]) };
}

/** Polar's subscription event for a pay-first purchase: no external id, the intent in the metadata. */
async function payFirstEvent(intentId: string, subId: string, over: Record<string, unknown> = {}) {
  const body = await subscriptionEvent("ws_unused", "monthly", {
    id: subId,
    customer: { id: `cus_${subId}`, external_id: null, email: "buyer@example.test" },
    metadata: { intentId },
    ...over,
  });
  return body;
}

describe("pay first, then sign up", () => {
  test("a visitor opens a checkout with no account; the cookie holds the claim, Polar only the id", async () => {
    const res = await stack.app.inject({
      method: "POST",
      url: "/v1/billing/checkout-intents",
      headers: { origin: STUDIO, "content-type": "application/json" },
      payload: { planKey: "starter", interval: "monthly" },
    });
    expect(res.statusCode).toBe(200);
    expect(BillingRedirect.parse(res.json()).url).toMatch(/^https:\/\/polar\.sh\//);
    const setCookie = String(res.headers["set-cookie"]);
    expect(setCookie).toMatch(
      /^wakeel_checkout=cki_[0-9a-z]{26}\.[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/,
    );
    const sent = polar.checkouts.at(-1);
    expect(sent).toMatchObject({
      externalCustomerId: null,
      customerEmail: null,
      successUrl: `${STUDIO}/billing/welcome?checkout={CHECKOUT_ID}`,
    });
    expect(String(sent?.metadata["intentId"])).toMatch(/^cki_/);
    // The secret never leaves the browser's cookie.
    const secret = setCookie.split(";")[0]?.split(".")[1] as string;
    expect(JSON.stringify(sent)).not.toContain(secret);
  });

  test("paid, then claimed by a new owner for a workspace: Starter turns on and Polar's customer is linked", async () => {
    const { intent, intentId } = await openPayFirst();
    const { owner, workspaceId } = await customerWorkspace(stack);

    expect(BillingClaim.parse((await withIntent(owner, intent, "GET", "/v1/billing/claim")).json())).toEqual({
      state: "waiting",
      planKey: "starter",
      interval: "monthly",
    });
    const early = await withIntent(owner, intent, "POST", `/v1/workspaces/${workspaceId}/billing/claim`);
    expect(early.json().code).toBe("billing_claim_waiting");

    const subId = `pf_${workspaceId}`;
    expect((await deliver(await payFirstEvent(intentId, subId))).statusCode).toBe(200);
    expect(BillingClaim.parse((await withIntent(owner, intent, "GET", "/v1/billing/claim")).json()).state).toBe(
      "ready",
    );

    const claimed = await withIntent(owner, intent, "POST", `/v1/workspaces/${workspaceId}/billing/claim`);
    expect(claimed.statusCode).toBe(200);
    expect(WorkspaceBilling.parse(claimed.json()).subscription).toMatchObject({
      planKey: "starter",
      provider: "polar",
    });
    expect(String(claimed.headers["set-cookie"])).toMatch(
      /^wakeel_checkout=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0/,
    );
    expect(polar.linked.at(-1)).toEqual([`cus_${subId}`, workspaceId]);

    // Same claim again: nothing changes. The browser now reads it as claimed.
    expect((await withIntent(owner, intent, "POST", `/v1/workspaces/${workspaceId}/billing/claim`)).statusCode).toBe(
      200,
    );
    expect(BillingClaim.parse((await withIntent(owner, intent, "GET", "/v1/billing/claim")).json())).toMatchObject({
      state: "claimed",
      workspaceId,
    });

    // A renewal still has no external id in this test; it lands on the claimed workspace's row.
    const later = new Date(Date.now() + 1000).toISOString();
    const renewal = await payFirstEvent(intentId, subId, { modified_at: later, cancel_at_period_end: true });
    expect((await deliver(renewal)).statusCode).toBe(200);
    const after = WorkspaceBilling.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing`)).json());
    expect(after.subscription?.cancelAtPeriodEnd).toBe(true);
  });

  test("a purchase can be claimed once, only with the cookie, and only into a workspace the caller owns", async () => {
    const { intent, intentId } = await openPayFirst();
    await deliver(await payFirstEvent(intentId, `pf_once_${intentId}`));
    const a = await customerWorkspace(stack);
    const b = await customerWorkspace(stack);

    const noCookie = await a.owner.send("POST", `/v1/workspaces/${a.workspaceId}/billing/claim`);
    expect(noCookie.json().code).toBe("billing_claim_missing");
    const forged = await withIntent(
      a.owner,
      `${intent.split(".")[0]}.${"A".repeat(43)}`,
      "POST",
      `/v1/workspaces/${a.workspaceId}/billing/claim`,
    );
    expect(forged.json().code).toBe("billing_claim_missing");

    const admin = await memberWith(a.workspaceId, "admin");
    expect((await withIntent(admin, intent, "POST", `/v1/workspaces/${a.workspaceId}/billing/claim`)).statusCode).toBe(
      403,
    );

    expect(
      (await withIntent(a.owner, intent, "POST", `/v1/workspaces/${a.workspaceId}/billing/claim`)).statusCode,
    ).toBe(200);
    const second = await withIntent(b.owner, intent, "POST", `/v1/workspaces/${b.workspaceId}/billing/claim`);
    expect(second.json().code).toBe("billing_claim_taken");
    // Someone else holding the cookie learns nothing about whose workspace it went to.
    expect(BillingClaim.parse((await withIntent(b.owner, intent, "GET", "/v1/billing/claim")).json())).toEqual({
      state: "none",
    });
  });
});

describe("payments and invoices", () => {
  test("an owner sees the workspace's orders and gets its invoices; another workspace's order is not found", async () => {
    const { owner, workspaceId } = await customerWorkspace(stack);
    await deliver(
      await subscriptionEvent(workspaceId, "monthly", {
        customer: { id: `cus_${workspaceId}`, external_id: workspaceId },
      }),
    );
    const mine: PolarOrder = {
      id: `ord_${workspaceId}`,
      createdAt: new Date().toISOString(),
      description: "Wakeelk Starter, monthly",
      totalAmount: 20000,
      refundedAmount: 0,
      currency: "usd",
      status: "paid",
      paid: true,
      invoiceNumber: "WAK-0001",
      isInvoiceGenerated: true,
      customerId: `cus_${workspaceId}`,
      customerExternalId: workspaceId,
    };
    const theirs: PolarOrder = { ...mine, id: "ord_someone_else", customerId: "cus_other", customerExternalId: null };
    polar.orders.push(mine, theirs);
    polar.invoices.set(mine.id, "https://polar.sh/invoices/WAK-0001.pdf");

    const list = BillingOrderList.parse((await owner.get(`/v1/workspaces/${workspaceId}/billing/orders`)).json());
    expect(list.orders.map((o) => o.id)).toEqual([mine.id]);
    const invoice = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice`);
    expect(BillingRedirect.parse(invoice.json()).url).toBe("https://polar.sh/invoices/WAK-0001.pdf");
    const other = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/orders/${theirs.id}/invoice`);
    expect(other.statusCode).toBe(404);

    polar.invoices.set(mine.id, undefined);
    const pending = await owner.send("POST", `/v1/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice`);
    expect(pending.json().code).toBe("billing_invoice_pending");

    const viewer = await memberWith(workspaceId, "viewer");
    expect((await viewer.get(`/v1/workspaces/${workspaceId}/billing/orders`)).statusCode).toBe(403);

    // Polar's invoice is the only one: Wakeelk serves no PDF of its own (Polar terms §10.1).
    expect((await owner.get(`/v1/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice.pdf`)).statusCode).toBe(
      404,
    );

    // The Back Office sees the same payments and invoice; a customer is not an administrator.
    const billingAdmin = await adminWith(stack, "billing");
    const adminList = BillingOrderList.parse(
      (await billingAdmin.get(`/v1/admin/workspaces/${workspaceId}/billing/orders`)).json(),
    );
    expect(adminList.orders.map((o) => o.id)).toEqual([mine.id]);
    polar.invoices.set(mine.id, "https://polar.sh/invoices/WAK-0001.pdf");
    const adminInvoice = await billingAdmin.send(
      "POST",
      `/v1/admin/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice`,
    );
    expect(BillingRedirect.parse(adminInvoice.json()).url).toBe("https://polar.sh/invoices/WAK-0001.pdf");
    const adminOther = await billingAdmin.send(
      "POST",
      `/v1/admin/workspaces/${workspaceId}/billing/orders/${theirs.id}/invoice`,
    );
    expect(adminOther.statusCode).toBe(404);
    expect(
      (await owner.send("POST", `/v1/admin/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice`)).statusCode,
    ).toBe(403);
    expect(
      (await billingAdmin.get(`/v1/admin/workspaces/${workspaceId}/billing/orders/${mine.id}/invoice.pdf`)).statusCode,
    ).toBe(404);
    expect((await owner.get(`/v1/admin/workspaces/${workspaceId}/billing/orders`)).statusCode).toBe(403);
  });
});

describe("the daily comparison with Polar (security audit F-06)", () => {
  test("a webhook that never arrived is reported; one that did is not", async () => {
    const { workspaceId: delivered } = await customerWorkspace(stack);
    const { workspaceId: lost } = await customerWorkspace(stack);
    const ok = await subscriptionEvent(delivered, "monthly");
    expect((await deliver(ok)).statusCode).toBe(200);
    const missed = (await subscriptionEvent(lost, "monthly")).data;

    const settled = new Date(Date.now() + 60 * 60_000);
    const logged: object[] = [];
    const drift = await reconcileOnce({
      db: stack.db,
      polar: {
        listSubscriptions: async () => ({
          items: [PolarSubscription.parse(ok.data), PolarSubscription.parse(missed)],
          unreadable: [],
        }),
      },
      logger: { info: () => {}, error: (obj) => logged.push(obj) },
      now: () => settled,
    });
    const mine = drift.filter((d) => d.workspaceId === delivered || d.workspaceId === lost);
    expect(mine).toEqual([
      { kind: "paid_without_plan", subscriptionId: `polar_sub_${lost}`, workspaceId: lost, detail: "active" },
    ]);
    expect(logged).toContainEqual(mine[0]);
  });
});
