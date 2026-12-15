import {
  ChangeSubscriptionPlanRequest,
  CreateSubscriptionRequest,
  ExtendSubscriptionRequest,
  type Subscription,
  SubscriptionList,
  SubscriptionListQuery,
  SubscriptionParams,
  SubscriptionReasonRequest,
  Subscription as SubscriptionSchema,
  WorkspaceParams,
} from "@wakeel/contracts";
import {
  type Changed,
  cancelSubscription,
  changeSubscriptionPlan,
  createSubscription,
  extendSubscription,
  listSubscriptions,
  type PlatformDb,
  resumeSubscription,
  suspendSubscription,
} from "@wakeel/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type AdminActor, adminChange, requireAdmin, requireStepUp } from "../admin";
import { pathParams } from "../params";
import { etag, expectedRevision } from "../revision";
import type { StudioDeps } from "../studio";

/**
 * Subscriptions in the Back Office (ADR-098 §4): the list, and the six actions that change one.
 *
 * Every action needs `subscriptions.write`, a reason (in the body schema), and the revision the
 * administrator was looking at (If-Match). Each writes an admin audit entry naming the workspace,
 * with the subscription before and after, so the workspace's audit trail is its history. The change
 * and its entry commit in one transaction (ADR-103).
 */

const audited = (s: Subscription) => ({
  planKey: s.planKey,
  planVersion: s.planVersion,
  interval: s.interval,
  status: s.status,
  currentPeriodEnd: s.currentPeriodEnd.toISOString(),
});

const subscriptionParam = (request: FastifyRequest): string => pathParams(SubscriptionParams, request).subscriptionId;

export async function subscriptionRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  /** Makes the change and records it in one transaction, then answers with the new state. */
  async function done(
    request: FastifyRequest,
    reply: FastifyReply,
    actor: AdminActor,
    action: string,
    reason: string,
    change: (tx: PlatformDb) => Promise<Changed>,
  ) {
    const { after } = await adminChange(
      { deps, request, actor, permission: "subscriptions.write" },
      change,
      ({ before, after }) => ({
        action,
        targetType: "subscription",
        targetId: after.id,
        targetWorkspaceId: after.workspaceId,
        before: audited(before),
        after: { ...audited(after), reason },
      }),
    );
    return reply.header("etag", etag(after.revision)).send(SubscriptionSchema.parse(after));
  }

  app.get("/v1/admin/subscriptions", async (request, reply) => {
    await requireAdmin(deps, request, reply, "subscriptions.read");
    const query = SubscriptionListQuery.parse(request.query);
    const body = SubscriptionList.parse(await listSubscriptions(deps.db.platform, query, deps.now()));
    return reply.header("cache-control", "no-store").send(body);
  });

  app.post("/v1/admin/workspaces/:workspaceId/subscription", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const { workspaceId } = pathParams(WorkspaceParams, request);
    const body = CreateSubscriptionRequest.parse(request.body);
    const created = await adminChange(
      { deps, request, actor, permission: "subscriptions.write" },
      (tx) =>
        createSubscription(tx, {
          workspaceId,
          planKey: body.planKey,
          interval: body.interval,
          periodEnd: body.periodEnd,
          createdBy: actor.userId,
          now: deps.now(),
        }),
      (c: Subscription) => ({
        action: "subscription.create",
        targetType: "subscription",
        targetId: c.id,
        targetWorkspaceId: c.workspaceId,
        after: { ...audited(c), reason: body.reason },
      }),
    );
    return reply.code(201).header("etag", etag(created.revision)).send(SubscriptionSchema.parse(created));
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/plan", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const body = ChangeSubscriptionPlanRequest.parse(request.body);
    const id = subscriptionParam(request);
    const revision = expectedRevision(request);
    return done(request, reply, actor, "subscription.change_plan", body.reason, (tx) =>
      changeSubscriptionPlan(tx, { id, revision, planKey: body.planKey, now: deps.now() }),
    );
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/extend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const body = ExtendSubscriptionRequest.parse(request.body);
    const id = subscriptionParam(request);
    const revision = expectedRevision(request);
    return done(request, reply, actor, "subscription.extend", body.reason, (tx) =>
      extendSubscription(tx, { id, revision, days: body.days, now: deps.now() }),
    );
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/suspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    await requireStepUp(deps, actor);
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const id = subscriptionParam(request);
    const revision = expectedRevision(request);
    return done(request, reply, actor, "subscription.suspend", reason, (tx) =>
      suspendSubscription(tx, { id, revision, by: actor.userId, reason, now: deps.now() }),
    );
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/resume", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const id = subscriptionParam(request);
    const revision = expectedRevision(request);
    return done(request, reply, actor, "subscription.resume", reason, (tx) =>
      resumeSubscription(tx, { id, revision, now: deps.now() }),
    );
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/cancel", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    await requireStepUp(deps, actor);
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const id = subscriptionParam(request);
    const revision = expectedRevision(request);
    return done(request, reply, actor, "subscription.cancel", reason, (tx) =>
      cancelSubscription(tx, { id, revision, by: actor.userId, reason, now: deps.now() }),
    );
  });
}
