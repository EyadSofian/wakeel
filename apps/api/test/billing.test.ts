import { BillingRedirect, newId, WorkspaceBilling } from "@wakeel/contracts";
import { priceForSale, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import type { CreateCheckoutInput, PolarClient, PolarProduct } from "../src/billing/polar";
import { signPolarWebhook } from "../src/billing/signature";
import { customerWorkspace } from "./admin-helpers";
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
  const client: PolarClient = {
    productForPlanPrice: async (planPriceId) => products.get(planPriceId),
    createCheckout: async (input) => {
      checkouts.push(input);
      return { url: `https://polar.sh/checkout/polar_c_${checkouts.length}` };
    },
    createPortalSession: async ({ externalCustomerId }) => {
      portals.push(externalCustomerId);
      return { url: `https://polar.sh/wakeelk/portal?customer_session_token=t_${portals.length}` };
    },
  };
  return { client, products, checkouts, portals };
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
    expect(read).toEqual({ configured: false, subscription: null });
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
    expect(polar.portals.at(-1)).toBe(workspaceId);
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
