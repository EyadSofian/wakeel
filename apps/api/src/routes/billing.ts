import { BRAND } from "@wakeel/config";
import {
  AppError,
  BillingCheckoutRequest,
  BillingRedirect,
  billingReturnUrl,
  PolarWebhookEnvelope,
  polarInterval,
  WorkspaceBilling,
} from "@wakeel/contracts";
import { hasPolarCustomer, priceForSale, receivePolarEvent, workspaceBilling } from "@wakeel/db";
import type { FastifyInstance } from "fastify";
import type { PolarClient, PolarProduct } from "../billing/polar";
import { verifyPolarSignature } from "../billing/signature";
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
    const body = WorkspaceBilling.parse({
      configured: billing !== undefined,
      subscription: await workspaceBilling(studio.db.platform, workspaceId),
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
    if (!(await hasPolarCustomer(studio.db.platform, workspaceId))) throw new AppError("billing_no_customer");
    const portal = await billing.polar.createPortalSession({
      externalCustomerId: workspaceId,
      returnUrl: billingReturnUrl(studio.studioOrigin, workspaceId, false),
    });
    if (portal === undefined) throw new AppError("billing_no_customer");
    // A portal link carries a temporary token: never cached.
    return reply.header("cache-control", "no-store").send(BillingRedirect.parse(portal));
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
