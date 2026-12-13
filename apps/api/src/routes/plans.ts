import { createHash } from "node:crypto";
import {
  type AdminPlan,
  AdminPlanHistory,
  AdminPlanList,
  AdminPlan as AdminPlanSchema,
  AppError,
  CreatePlanRequest,
  PlanDraftBody,
  PlanId,
  PlanKey,
  PublicPlansResponse,
  RetirePlanRequest,
} from "@wakeel/contracts";
import {
  createPlan,
  createPlanDraft,
  deletePlanDraft,
  getPlanVersion,
  listPlanFamilies,
  listPublicPlans,
  planHistory,
  publishPlan,
  retirePlan,
  updatePlanDraft,
} from "@wakeel/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { auditAdmin, requireAdmin } from "../admin";
import { etag, expectedRevision } from "../revision";
import type { StudioDeps } from "../studio";

/**
 * The plan catalogue over HTTP (ADR-098 §§1–2).
 *
 * `/v1/admin/plans*` is the Back Office's: every route passes `requireAdmin` with a `plans.*`
 * permission, and every mutation writes an admin audit entry. `/v1/plans` is public: what is on
 * sale, cacheable, with no session needed.
 *
 * The two live in one module because they share one cache: publishing or retiring here drops the
 * public answer at once in this process, instead of waiting out its lifetime.
 */

/** How long this process reuses the public answer. Other instances converge within this. */
const PUBLIC_CACHE_MS = 30_000;

/** Browser and proxy caching for `/v1/plans`: a minute fresh, ten minutes served stale while refreshed. */
const PUBLIC_CACHE_CONTROL = "public, max-age=60, stale-while-revalidate=600";

const planIdParam = (request: FastifyRequest): string => {
  const parsed = PlanId.safeParse((request.params as { planId?: string }).planId);
  if (!parsed.success) throw new AppError("plan_not_found");
  return parsed.data;
};

const planKeyParam = (request: FastifyRequest): string => {
  const parsed = PlanKey.safeParse((request.params as { key?: string }).key);
  if (!parsed.success) throw new AppError("plan_not_found");
  return parsed.data;
};

/** What the audit log keeps about a version: enough to answer "what changed", no free text but names. */
const auditView = (plan: AdminPlan) => ({
  key: plan.key,
  version: plan.version,
  status: plan.status,
  name: plan.name,
  isPublic: plan.isPublic,
  sortOrder: plan.sortOrder,
  limits: plan.limits,
  capabilities: plan.capabilities,
  prices: plan.prices,
});

export async function planRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  let cached: { body: string; etag: string; at: number } | undefined;
  const dropPublicCache = () => {
    cached = undefined;
  };

  // Public ----------------------------------------------------------------------------------------

  /**
   * The plans on sale: published and public, in sort order. No session, no cookie read, nothing a
   * visitor could change. The body is the same for everyone, so it is cached and served with a
   * strong ETag; a matching If-None-Match answers 304.
   */
  app.get("/v1/plans", async (request, reply) => {
    const now = Date.now();
    if (cached === undefined || now - cached.at > PUBLIC_CACHE_MS) {
      const body = JSON.stringify(PublicPlansResponse.parse({ plans: await listPublicPlans(deps.db.platform) }));
      cached = { body, etag: `"${createHash("sha256").update(body).digest("base64url")}"`, at: now };
    }
    reply.header("cache-control", PUBLIC_CACHE_CONTROL).header("etag", cached.etag);
    if (request.headers["if-none-match"] === cached.etag) return reply.code(304).send();
    return reply.type("application/json; charset=utf-8").send(cached.body);
  });

  // Back Office -------------------------------------------------------------------------------------

  app.get("/v1/admin/plans", async (request, reply) => {
    await requireAdmin(deps, request, reply, "plans.read");
    const body = AdminPlanList.parse({ plans: await listPlanFamilies(deps.db.platform) });
    return reply.header("cache-control", "no-store").send(body);
  });

  /** Every version of one plan, newest first: the version history. */
  app.get("/v1/admin/plans/:key", async (request, reply) => {
    await requireAdmin(deps, request, reply, "plans.read");
    const key = planKeyParam(request);
    const body = AdminPlanHistory.parse({ key, versions: await planHistory(deps.db.platform, key) });
    return reply.header("cache-control", "no-store").send(body);
  });

  app.get("/v1/admin/plans/versions/:planId", async (request, reply) => {
    await requireAdmin(deps, request, reply, "plans.read");
    const plan = await getPlanVersion(deps.db.platform, planIdParam(request));
    return reply.header("cache-control", "no-store").header("etag", etag(plan.revision)).send(plan);
  });

  /** A new plan key, as version 1 in draft. Nothing is on sale until it is published. */
  app.post("/v1/admin/plans", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const body = CreatePlanRequest.parse(request.body);
    const plan = await createPlan(deps.db.platform, body, actor.userId, deps.now());
    await auditAdmin(deps, request, actor, "plans.write", {
      action: "plan.create",
      targetType: "plan",
      targetId: plan.id,
      after: auditView(plan),
    });
    return reply.code(201).header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  /** The next version of a key, as a draft copied from its newest version. */
  app.post("/v1/admin/plans/:key/draft", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const plan = await createPlanDraft(deps.db.platform, planKeyParam(request), actor.userId, deps.now());
    await auditAdmin(deps, request, actor, "plans.write", {
      action: "plan.draft",
      targetType: "plan",
      targetId: plan.id,
      after: auditView(plan),
    });
    return reply.code(201).header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  app.put("/v1/admin/plans/versions/:planId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const id = planIdParam(request);
    const revision = expectedRevision(request);
    const body = PlanDraftBody.parse(request.body);
    const before = await getPlanVersion(deps.db.platform, id);
    const plan = await updatePlanDraft(deps.db.platform, id, revision, body, deps.now());
    await auditAdmin(deps, request, actor, "plans.write", {
      action: "plan.update",
      targetType: "plan",
      targetId: plan.id,
      before: auditView(before),
      after: auditView(plan),
    });
    return reply.header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  app.delete("/v1/admin/plans/versions/:planId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const deleted = await deletePlanDraft(deps.db.platform, planIdParam(request), expectedRevision(request));
    await auditAdmin(deps, request, actor, "plans.write", {
      action: "plan.delete_draft",
      targetType: "plan",
      targetId: deleted.id,
      before: auditView(deleted),
    });
    return reply.code(204).send();
  });

  /**
   * Puts a draft on sale, retiring the version it replaces. The Back Office asks for confirmation
   * first; the server's guard is the permission, the revision and the draft-only rule.
   */
  app.post("/v1/admin/plans/versions/:planId/publish", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.publish");
    const { published, superseded } = await publishPlan(
      deps.db.platform,
      planIdParam(request),
      expectedRevision(request),
      actor.userId,
      deps.now(),
    );
    dropPublicCache();
    await auditAdmin(deps, request, actor, "plans.publish", {
      action: "plan.publish",
      targetType: "plan",
      targetId: published.id,
      before: superseded ? auditView(superseded) : undefined,
      after: auditView(published),
    });
    return reply.header("etag", etag(published.revision)).send(AdminPlanSchema.parse(published));
  });

  /** Takes a key off sale. Customers on it keep their version (ADR-098 §1). */
  app.post("/v1/admin/plans/versions/:planId/retire", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.publish");
    const { reason } = RetirePlanRequest.parse(request.body);
    const plan = await retirePlan(deps.db.platform, planIdParam(request), actor.userId, reason, deps.now());
    dropPublicCache();
    await auditAdmin(deps, request, actor, "plans.publish", {
      action: "plan.retire",
      targetType: "plan",
      targetId: plan.id,
      after: { ...auditView(plan), reason },
    });
    return reply.send(AdminPlanSchema.parse(plan));
  });
}
