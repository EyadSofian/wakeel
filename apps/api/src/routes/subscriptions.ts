import {
  AppError,
  ChangeSubscriptionPlanRequest,
  CreateSubscriptionRequest,
  ExtendSubscriptionRequest,
  type Subscription,
  SubscriptionId,
  SubscriptionList,
  SubscriptionListQuery,
  SubscriptionReasonRequest,
  Subscription as SubscriptionSchema,
  WorkspaceId,
} from "@wakeel/contracts";
import {
  type Changed,
  cancelSubscription,
  changeSubscriptionPlan,
  createSubscription,
  extendSubscription,
  listSubscriptions,
  resumeSubscription,
  suspendSubscription,
} from "@wakeel/db";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type AdminActor, auditAdmin, requireAdmin } from "../admin";
import { etag, expectedRevision } from "../revision";
import type { StudioDeps } from "../studio";

/**
 * Subscriptions in the Back Office (ADR-098 §4): the list, and the six actions that change one.
 *
 * Every action needs `subscriptions.write`, a reason (in the body schema), and the revision the
 * administrator was looking at (If-Match). Each writes an admin audit entry naming the workspace,
 * with the subscription before and after, so the workspace's audit trail is its history.
 */

const audited = (s: Subscription) => ({
  planKey: s.planKey,
  planVersion: s.planVersion,
  interval: s.interval,
  status: s.status,
  currentPeriodEnd: s.currentPeriodEnd.toISOString(),
});

const subscriptionParam = (request: FastifyRequest): string => {
  const parsed = SubscriptionId.safeParse((request.params as { subscriptionId?: string }).subscriptionId);
  if (!parsed.success) throw new AppError("not_found");
  return parsed.data;
};

export async function subscriptionRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  /** Records the change and answers with the new state and its revision. */
  async function done(
    request: FastifyRequest,
    reply: FastifyReply,
    actor: AdminActor,
    action: string,
    { before, after }: Changed,
    reason: string,
  ) {
    await auditAdmin(deps, request, actor, "subscriptions.write", {
      action,
      targetType: "subscription",
      targetId: after.id,
      targetWorkspaceId: after.workspaceId,
      before: audited(before),
      after: { ...audited(after), reason },
    });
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
    const workspace = WorkspaceId.safeParse((request.params as { workspaceId?: string }).workspaceId);
    if (!workspace.success) throw new AppError("not_found");
    const body = CreateSubscriptionRequest.parse(request.body);
    const created = await createSubscription(deps.db.platform, {
      workspaceId: workspace.data,
      planKey: body.planKey,
      interval: body.interval,
      periodEnd: body.periodEnd,
      createdBy: actor.userId,
      now: deps.now(),
    });
    await auditAdmin(deps, request, actor, "subscriptions.write", {
      action: "subscription.create",
      targetType: "subscription",
      targetId: created.id,
      targetWorkspaceId: created.workspaceId,
      after: { ...audited(created), reason: body.reason },
    });
    return reply.code(201).header("etag", etag(created.revision)).send(SubscriptionSchema.parse(created));
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/plan", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const body = ChangeSubscriptionPlanRequest.parse(request.body);
    const changed = await changeSubscriptionPlan(deps.db.platform, {
      id: subscriptionParam(request),
      revision: expectedRevision(request),
      planKey: body.planKey,
      now: deps.now(),
    });
    return done(request, reply, actor, "subscription.change_plan", changed, body.reason);
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/extend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const body = ExtendSubscriptionRequest.parse(request.body);
    const changed = await extendSubscription(deps.db.platform, {
      id: subscriptionParam(request),
      revision: expectedRevision(request),
      days: body.days,
      now: deps.now(),
    });
    return done(request, reply, actor, "subscription.extend", changed, body.reason);
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/suspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const changed = await suspendSubscription(deps.db.platform, {
      id: subscriptionParam(request),
      revision: expectedRevision(request),
      by: actor.userId,
      reason,
      now: deps.now(),
    });
    return done(request, reply, actor, "subscription.suspend", changed, reason);
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/resume", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const changed = await resumeSubscription(deps.db.platform, {
      id: subscriptionParam(request),
      revision: expectedRevision(request),
      now: deps.now(),
    });
    return done(request, reply, actor, "subscription.resume", changed, reason);
  });

  app.post("/v1/admin/subscriptions/:subscriptionId/cancel", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.write");
    const { reason } = SubscriptionReasonRequest.parse(request.body);
    const changed = await cancelSubscription(deps.db.platform, {
      id: subscriptionParam(request),
      revision: expectedRevision(request),
      by: actor.userId,
      reason,
      now: deps.now(),
    });
    return done(request, reply, actor, "subscription.cancel", changed, reason);
  });
}
