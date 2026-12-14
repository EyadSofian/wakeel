import { randomBytes } from "node:crypto";
import { BRAND } from "@wakeel/config";
import {
  AppError,
  BillingCheckoutRequest,
  BillingClaim,
  BillingOrderList,
  BillingRedirect,
  billingReturnUrl,
  billingWelcomeUrl,
  CHECKOUT_INTENT_COOKIE,
  CheckoutIntentId,
  newId,
  PolarWebhookEnvelope,
  polarInterval,
  WorkspaceBilling,
  WorkspaceId,
} from "@wakeel/contracts";
import {
  CHECKOUT_INTENT_DAYS,
  checkoutIntentState,
  claimCheckoutIntent,
  createCheckoutIntent,
  getTrial,
  hashIntentSecret,
  type PriceForSale,
  polarCustomerOf,
  priceForSale,
  receivePolarEvent,
  workspaceBilling,
} from "@wakeel/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { requireAdmin } from "../admin";
import { invoiceFromOrder, renderInvoicePdf } from "../billing/invoice-pdf";
import type { PolarClient, PolarCustomerRef, PolarOrder, PolarProduct } from "../billing/polar";
import { verifyPolarSignature } from "../billing/signature";
import { requireSession } from "../session";
import { requireMember, type StudioDeps } from "../studio";

/**
 * Paying through Polar (ADR-106 §§3, 5).
 *
 * - `GET  /v1/workspaces/:id/billing`          what the workspace pays for, for any member.
 * - `POST /v1/workspaces/:id/billing/checkout` a Polar checkout for a plan, for the owner.
 * - `POST /v1/workspaces/:id/billing/portal`   Polar's customer portal, for the owner.
 * - `POST /v1/billing/polar/webhook`           Polar's signed events; the only thing that grants.
 *
 * The redirect back from Polar grants nothing: only a verified webhook writes a subscription.
 */

export interface BillingDeps {
  polar: PolarClient;
  /** POLAR_WEBHOOK_SECRET. Never logged. */
  webhookSecret: string;
}

export interface BillingRouteDeps {
  studio: StudioDeps;
  /** Absent: payments are not configured, and every route but the read says so. */
  billing?: BillingDeps;
}

const WEBHOOK_BODY_LIMIT = 1_048_576;

const notConfigured = () => new AppError("billing_not_configured", { contactEmail: BRAND.contactEmail });

export async function billingRoutes(app: FastifyInstance, deps: BillingRouteDeps): Promise<void> {
  const { studio, billing } = deps;

  app.get("/v1/workspaces/:workspaceId/billing", async (request, reply) => {
    const { workspaceId } = await requireMember(studio, request, reply, "workspace.read");
    const trial = await studio.db.withWorkspace(workspaceId, (tx) => getTrial(tx, "active"));
    const now = studio.now();
    const body = WorkspaceBilling.parse({
      configured: billing !== undefined,
      subscription: await workspaceBilling(studio.db.platform, workspaceId),
      trial: trial !== undefined && trial.endsAt > now ? { planKey: trial.planKey, endsAt: trial.endsAt } : null,
    });
    return reply.header("cache-control", "no-store").send(body);
  });

  app.post("/v1/workspaces/:workspaceId/billing/checkout", async (request, reply) => {
    const { workspaceId, session } = await requireMember(studio, request, reply, "billing.manage");
    if (billing === undefined) throw notConfigured();
    const input = BillingCheckoutRequest.parse(request.body);

    // A second checkout while one subscription is paid would charge twice. Changes go through the portal.
    const current = await workspaceBilling(studio.db.platform, workspaceId);
    if (current?.provider === "polar") throw new AppError("billing_subscription_active");

    const price = await priceForSale(studio.db.platform, input.planKey, input.interval);
    const product = await billing.polar.productForPlanPrice(price.planPriceId);
    if (product === undefined || !sells(product, price.amountCents, price.currency, input.interval)) {
      // The catalogue and Polar disagree. Refuse rather than charge a different amount than we show.
      request.log.error(
        { planPriceId: price.planPriceId, productId: product?.id ?? null },
        "polar product missing or does not match the plan price",
      );
      throw new AppError("plan_not_for_sale_online", { key: input.planKey });
    }

    const checkout = await billing.polar.createCheckout({
      productId: product.id,
      externalCustomerId: workspaceId,
      customerEmail: session.user.email,
      customerName: session.user.name || null,
      customerIpAddress: request.ip || null,
      metadata: {
        workspaceId,
        planKey: price.planKey,
        planVersion: price.planVersion,
        interval: price.interval,
        planPriceId: price.planPriceId,
        userId: session.user.id,
      },
      successUrl: billingReturnUrl(studio.studioOrigin, workspaceId, true),
      returnUrl: billingReturnUrl(studio.studioOrigin, workspaceId, false),
    });
    request.log.info({ workspaceId, planPriceId: price.planPriceId }, "polar checkout created");
    return reply.header("cache-control", "no-store").send(BillingRedirect.parse(checkout));
  });

  app.post("/v1/workspaces/:workspaceId/billing/portal", async (request, reply) => {
    const { workspaceId } = await requireMember(studio, request, reply, "billing.manage");
    if (billing === undefined) throw notConfigured();
    const customer = await customerRef(studio, workspaceId);
    const portal = await billing.polar.createPortalSession({
      ...customer,
      returnUrl: billingReturnUrl(studio.studioOrigin, workspaceId, false),
    });
    if (portal === undefined) throw new AppError("billing_no_customer");
    // A portal link carries a temporary token: never cached.
    return reply.header("cache-control", "no-store").send(BillingRedirect.parse(portal));
  });

  // Payments and invoices ------------------------------------------------------------------------

  app.get("/v1/workspaces/:workspaceId/billing/orders", async (request, reply) => {
    const { workspaceId } = await requireMember(studio, request, reply, "workspace.update");
    if (billing === undefined) throw notConfigured();
    const customer = await polarCustomerOf(studio.db.platform, workspaceId);
    const orders = customer === undefined ? [] : await billing.polar.listOrders(toRef(customer, workspaceId));
    const body = BillingOrderList.parse({ orders: orders.map(listed) });
    return reply.header("cache-control", "no-store").send(body);
  });

  app.post("/v1/workspaces/:workspaceId/billing/orders/:orderId/invoice", async (request, reply) => {
    const { workspaceId } = await requireMember(studio, request, reply, "workspace.update");
    if (billing === undefined) throw notConfigured();
    // Another customer's order is "not found", never "forbidden", so ids cannot be probed.
    const order = await ownedOrder(studio, billing, workspaceId, OrderParams.parse(request.params).orderId);
    const url = await billing.polar.invoiceUrl(order);
    if (url === undefined) throw new AppError("billing_invoice_pending");
    return reply.header("cache-control", "no-store").send(BillingRedirect.parse({ url }));
  });

  /** Wakeelk's own invoice for one of the workspace's orders, as a PDF (ADR-106 amendment 10). */
  app.get("/v1/workspaces/:workspaceId/billing/orders/:orderId/invoice.pdf", async (request, reply) => {
    const { workspaceId } = await requireMember(studio, request, reply, "workspace.update");
    if (billing === undefined) throw notConfigured();
    const order = await ownedOrder(studio, billing, workspaceId, OrderParams.parse(request.params).orderId);
    return sendInvoice(reply, order);
  });

  // The Back Office: every subscriber's payments and invoices (ADR-106 amendment 10) ---------------

  app.get("/v1/admin/workspaces/:workspaceId/billing/orders", async (request, reply) => {
    await requireAdmin(studio, request, reply, "subscriptions.read");
    if (billing === undefined) throw notConfigured();
    const { workspaceId } = AdminWorkspaceParams.parse(request.params);
    const customer = await polarCustomerOf(studio.db.platform, workspaceId);
    const orders = customer === undefined ? [] : await billing.polar.listOrders(toRef(customer, workspaceId));
    return reply.header("cache-control", "no-store").send(BillingOrderList.parse({ orders: orders.map(listed) }));
  });

  app.get("/v1/admin/workspaces/:workspaceId/billing/orders/:orderId/invoice.pdf", async (request, reply) => {
    await requireAdmin(studio, request, reply, "subscriptions.read");
    if (billing === undefined) throw notConfigured();
    const { workspaceId, orderId } = AdminOrderParams.parse(request.params);
    const order = await ownedOrder(studio, billing, workspaceId, orderId);
    return sendInvoice(reply, order);
  });

  // Pay first, then sign up (ADR-077 §6) -------------------------------------------------------------

  /*
   * Public: the pricing page opens a checkout before anyone signs in. The secret that will let this
   * browser claim the purchase goes into an HttpOnly cookie and is stored only as a hash; Polar gets
   * the intent's id in the metadata, never the secret. A small per-address limit keeps the route from
   * being used to spend Polar's rate limit.
   */
  const limiter = intentLimiter(studio.now);
  app.post("/v1/billing/checkout-intents", async (request, reply) => {
    if (billing === undefined) throw notConfigured();
    if (!limiter(request.ip)) throw new AppError("rate_limited", { retryAfter: "600" });
    const input = BillingCheckoutRequest.parse(request.body);
    const price = await priceForSale(studio.db.platform, input.planKey, input.interval);
    const product = await sellingProduct(billing, request, price, input.interval);
    const now = studio.now();
    const id = newId("cki");
    const secret = randomBytes(32).toString("base64url");
    await createCheckoutIntent(studio.db.platform, { id, secretHash: hashIntentSecret(secret), price, now });
    const checkout = await billing.polar.createCheckout({
      productId: product.id,
      externalCustomerId: null,
      customerEmail: null,
      customerName: null,
      customerIpAddress: request.ip || null,
      metadata: {
        intentId: id,
        planKey: price.planKey,
        planVersion: price.planVersion,
        interval: price.interval,
        planPriceId: price.planPriceId,
      },
      successUrl: billingWelcomeUrl(studio.studioOrigin),
      returnUrl: `${studio.studioOrigin}/pricing/`,
    });
    setIntentCookie(reply, studio.studioOrigin, `${id}.${secret}`, CHECKOUT_INTENT_DAYS * 86_400);
    request.log.info({ intentId: id, planPriceId: price.planPriceId }, "pay-first checkout created");
    return reply.header("cache-control", "no-store").send(BillingRedirect.parse(checkout));
  });

  /** Where this browser's purchase stands, for the signed-in person. */
  app.get("/v1/billing/claim", async (request, reply) => {
    const session = await requireSession(studio.auth, studio.studioOrigin, request, reply);
    const held = intentCookie(request);
    const body: BillingClaim =
      held === undefined
        ? { state: "none" }
        : await checkoutIntentState(studio.db.platform, { ...held, userId: session.user.id, now: studio.now() });
    return reply.header("cache-control", "no-store").send(BillingClaim.parse(body));
  });

  /**
   * Gives this browser's paid purchase to a workspace the caller owns. Needs the cookie (the browser
   * that paid) and an owner's session; the email on the receipt is never used.
   */
  app.post("/v1/workspaces/:workspaceId/billing/claim", async (request, reply) => {
    const { workspaceId, session } = await requireMember(studio, request, reply, "billing.manage");
    const held = intentCookie(request);
    if (held === undefined) throw new AppError("billing_claim_missing", { contactEmail: BRAND.contactEmail });
    let claimed: { providerCustomerId: string | null };
    try {
      claimed = await claimCheckoutIntent(studio.db.platform, {
        ...held,
        userId: session.user.id,
        workspaceId,
        now: studio.now(),
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === "billing_claim_missing" || error.code === "billing_claim_taken")
      ) {
        throw new AppError(error.code, { contactEmail: BRAND.contactEmail });
      }
      throw error;
    }
    setIntentCookie(reply, studio.studioOrigin, "", 0);
    // Best effort: with the workspace as Polar's external id, Polar's own pages and later events name it.
    // Renewals and the portal already work without it, through the stored customer id.
    if (billing !== undefined && claimed.providerCustomerId !== null) {
      await billing.polar.linkCustomer(claimed.providerCustomerId, workspaceId).catch((err: unknown) => {
        request.log.warn({ err, workspaceId }, "polar customer not linked to the workspace");
      });
    }
    request.log.info({ workspaceId, intentId: held.intentId }, "pay-first purchase claimed");
    const body = WorkspaceBilling.parse({
      configured: billing !== undefined,
      subscription: await workspaceBilling(studio.db.platform, workspaceId),
    });
    return reply.header("cache-control", "no-store").send(body);
  });

  // The webhook needs the exact bytes Polar signed, so it lives in its own scope with a parser that
  // keeps them. Every other route keeps Fastify's JSON parser.
  await app.register(async (scope) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("*", { parseAs: "buffer", bodyLimit: WEBHOOK_BODY_LIMIT }, (_req, body, done) => {
      done(null, body);
    });

    scope.post("/v1/billing/polar/webhook", async (request, reply) => {
      if (billing === undefined) throw notConfigured();
      const raw = request.body;
      if (!Buffer.isBuffer(raw)) throw new AppError("billing_webhook_invalid");

      const now = studio.now();
      const verified = verifyPolarSignature(raw, request.headers, billing.webhookSecret, now);
      if (!verified.ok) {
        request.log.warn({ reason: verified.reason }, "polar webhook signature rejected");
        throw new AppError("billing_webhook_invalid");
      }
      const { webhookId } = verified.value;

      let payload: unknown;
      try {
        payload = JSON.parse(raw.toString("utf8"));
      } catch {
        throw new AppError("validation_failed");
      }
      const envelope = PolarWebhookEnvelope.safeParse(payload);
      if (!envelope.success) throw new AppError("validation_failed");

      const result = await receivePolarEvent(studio.db.platform, {
        webhookId,
        envelope: envelope.data,
        payload,
        now,
      });
      const log = { webhookId, type: envelope.data.type, ...result };
      if (result.outcome === "unmatched") {
        // Stored, not applied. Someone paid and has nothing yet: this needs a person (runbook).
        request.log.error(log, "polar event not applied");
        return reply.code(202).send({ received: true });
      }
      request.log.info(log, "polar event received");
      return reply.code(200).send({ received: true });
    });
  });
}

const OrderId = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/);
const OrderParams = z.object({ orderId: OrderId });
const AdminWorkspaceParams = z.object({ workspaceId: WorkspaceId });
const AdminOrderParams = z.object({ workspaceId: WorkspaceId, orderId: OrderId });

const listed = (o: PolarOrder) => ({
  id: o.id,
  createdAt: o.createdAt,
  description: o.description,
  totalAmount: o.totalAmount,
  refundedAmount: o.refundedAmount,
  currency: o.currency,
  status: o.status,
  paid: o.paid,
  invoiceNumber: o.invoiceNumber,
});

/** The order when it belongs to the workspace's Polar customer; anyone else's is `not_found`. */
async function ownedOrder(
  studio: StudioDeps,
  billing: BillingDeps,
  workspaceId: string,
  orderId: string,
): Promise<PolarOrder> {
  const customer = await polarCustomerOf(studio.db.platform, workspaceId);
  const order = customer === undefined ? undefined : await billing.polar.getOrder(orderId);
  if (order === undefined || customer === undefined || !ownsOrder(order, customer, workspaceId)) {
    throw new AppError("not_found");
  }
  return order;
}

async function sendInvoice(reply: FastifyReply, order: PolarOrder) {
  const data = invoiceFromOrder(order);
  const pdf = await renderInvoicePdf(data);
  const file = `Wakeelk-invoice-${data.number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
  return reply
    .header("cache-control", "private, no-store")
    .header("content-disposition", `attachment; filename="${file}"`)
    .type("application/pdf")
    .send(pdf);
}

async function customerRef(studio: StudioDeps, workspaceId: string): Promise<PolarCustomerRef> {
  const customer = await polarCustomerOf(studio.db.platform, workspaceId);
  if (customer === undefined) throw new AppError("billing_no_customer");
  return toRef(customer, workspaceId);
}

const toRef = (customer: { customerId: string | null }, workspaceId: string): PolarCustomerRef =>
  customer.customerId !== null ? { customerId: customer.customerId } : { externalCustomerId: workspaceId };

const ownsOrder = (order: PolarOrder, customer: { customerId: string | null }, workspaceId: string): boolean =>
  customer.customerId !== null ? order.customerId === customer.customerId : order.customerExternalId === workspaceId;

/** The live Polar product that sells exactly this catalogue price, or `plan_not_for_sale_online`. */
async function sellingProduct(
  billing: BillingDeps,
  request: FastifyRequest,
  price: PriceForSale,
  interval: "monthly" | "annual",
): Promise<PolarProduct> {
  const product = await billing.polar.productForPlanPrice(price.planPriceId);
  if (product === undefined || !sells(product, price.amountCents, price.currency, interval)) {
    request.log.error(
      { planPriceId: price.planPriceId, productId: product?.id ?? null },
      "polar product missing or does not match the plan price",
    );
    throw new AppError("plan_not_for_sale_online", { key: price.planKey });
  }
  return product;
}

/** `<intentId>.<secret>` from the cookie, or undefined. */
function intentCookie(request: FastifyRequest): { intentId: string; secret: string } | undefined {
  const header = request.headers.cookie;
  if (typeof header !== "string") return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0 || part.slice(0, eq).trim() !== CHECKOUT_INTENT_COOKIE) continue;
    const value = decodeURIComponent(part.slice(eq + 1).trim());
    const dot = value.indexOf(".");
    const intentId = value.slice(0, dot);
    const secret = value.slice(dot + 1);
    if (dot > 0 && CheckoutIntentId.safeParse(intentId).success && /^[A-Za-z0-9_-]{43}$/.test(secret)) {
      return { intentId, secret };
    }
  }
  return undefined;
}

function setIntentCookie(reply: FastifyReply, studioOrigin: string, value: string, maxAgeSeconds: number): void {
  const secure = studioOrigin.startsWith("https://") ? "; Secure" : "";
  reply.header(
    "set-cookie",
    `${CHECKOUT_INTENT_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`,
  );
}

/** At most 10 pay-first checkouts per address per 10 minutes, in this process. */
function intentLimiter(now: () => Date): (ip: string) => boolean {
  const WINDOW_MS = 600_000;
  const LIMIT = 10;
  const seen = new Map<string, number[]>();
  return (ip) => {
    const t = now().getTime();
    const recent = (seen.get(ip) ?? []).filter((at) => t - at < WINDOW_MS);
    if (recent.length >= LIMIT) {
      seen.set(ip, recent);
      return false;
    }
    recent.push(t);
    seen.set(ip, recent);
    if (seen.size > 10_000) seen.clear();
    return true;
  };
}

/** Whether a Polar product sells exactly this price: one live fixed price, same amount and currency. */
function sells(product: PolarProduct, amountCents: number, currency: string, interval: "monthly" | "annual"): boolean {
  if (product.isArchived || product.recurringInterval !== polarInterval(interval)) return false;
  const live = product.prices.filter((p) => !p.isArchived);
  return (
    live.length === 1 &&
    live[0]?.amountType === "fixed" &&
    live[0].priceAmount === amountCents &&
    live[0].priceCurrency?.toLowerCase() === currency.toLowerCase()
  );
}
