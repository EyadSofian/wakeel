import { createHash } from "node:crypto";
import {
  type AdminPlan,
  AdminPlanHistory,
  AdminPlanList,
  AdminPlan as AdminPlanSchema,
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
import { z } from "zod";
import { adminChange, requireAdmin, requireStepUp } from "../admin";
import { pathParams } from "../params";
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

const planIdParam = (request: FastifyRequest): string =>
  pathParams(z.object({ planId: PlanId }), request, "plan_not_found").planId;

const planKeyParam = (request: FastifyRequest): string =>
  pathParams(z.object({ key: PlanKey }), request, "plan_not_found").key;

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

  /** What the audit log keeps about a plan change: the version before and after, and any reason. */
  const planEntry =
    <T>(action: string, pick: (result: T) => { id: string; before?: AdminPlan; after?: AdminPlan; reason?: string }) =>
    (result: T) => {
      const e = pick(result);
      return {
        action,
        targetType: "plan",
        targetId: e.id,
        before: e.before === undefined ? undefined : auditView(e.before),
        after:
          e.after === undefined
            ? undefined
            : { ...auditView(e.after), ...(e.reason === undefined ? {} : { reason: e.reason }) },
      };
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
    return reply
      .header("cache-control", "no-store")
      .header("etag", etag(plan.revision))
      .send(AdminPlanSchema.parse(plan));
  });

  /** A new plan key, as version 1 in draft. Nothing is on sale until it is published. */
  app.post("/v1/admin/plans", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const body = CreatePlanRequest.parse(request.body);
    const plan = await adminChange(
      { deps, request, actor, permission: "plans.write" },
      (tx) => createPlan(tx, body, actor.userId, deps.now()),
      planEntry("plan.create", (p: AdminPlan) => ({ id: p.id, after: p })),
    );
    return reply.code(201).header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  /** The next version of a key, as a draft copied from its newest version. */
  app.post("/v1/admin/plans/:key/draft", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const key = planKeyParam(request);
    const plan = await adminChange(
      { deps, request, actor, permission: "plans.write" },
      (tx) => createPlanDraft(tx, key, actor.userId, deps.now()),
      planEntry("plan.draft", (p: AdminPlan) => ({ id: p.id, after: p })),
    );
    return reply.code(201).header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  app.put("/v1/admin/plans/versions/:planId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const id = planIdParam(request);
    const revision = expectedRevision(request);
    const body = PlanDraftBody.parse(request.body);
    const { after: plan } = await adminChange(
      { deps, request, actor, permission: "plans.write" },
      async (tx) => ({
        before: await getPlanVersion(tx, id),
        after: await updatePlanDraft(tx, id, revision, body, deps.now()),
      }),
      planEntry("plan.update", (c: { before: AdminPlan; after: AdminPlan }) => ({ id: c.after.id, ...c })),
    );
    return reply.header("etag", etag(plan.revision)).send(AdminPlanSchema.parse(plan));
  });

  app.delete("/v1/admin/plans/versions/:planId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.write");
    const id = planIdParam(request);
    const revision = expectedRevision(request);
    await adminChange(
      { deps, request, actor, permission: "plans.write" },
      (tx) => deletePlanDraft(tx, id, revision),
      planEntry("plan.delete_draft", (p: AdminPlan) => ({ id: p.id, before: p })),
    );
    return reply.code(204).send();
  });

  /**
   * Puts a draft on sale, retiring the version it replaces. The Back Office asks for confirmation
   * first; the server's guard is the permission, the revision and the draft-only rule.
   */
  app.post("/v1/admin/plans/versions/:planId/publish", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.publish");
    const id = planIdParam(request);
    const revision = expectedRevision(request);
    const { published } = await adminChange(
      { deps, request, actor, permission: "plans.publish" },
      (tx) => publishPlan(tx, id, revision, actor.userId, deps.now()),
      planEntry("plan.publish", (r: { published: AdminPlan; superseded: AdminPlan | null }) => ({
        id: r.published.id,
        before: r.superseded ?? undefined,
        after: r.published,
      })),
    );
    // After the commit: dropping it earlier could let a request refill the cache with the old answer.
    dropPublicCache();
    return reply.header("etag", etag(published.revision)).send(AdminPlanSchema.parse(published));
  });

  /** Takes a key off sale. Customers on it keep their version (ADR-098 §1). */
  app.post("/v1/admin/plans/versions/:planId/retire", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "plans.publish");
    await requireStepUp(deps, actor);
    const { reason } = RetirePlanRequest.parse(request.body);
    const id = planIdParam(request);
    const plan = await adminChange(
      { deps, request, actor, permission: "plans.publish" },
      (tx) => retirePlan(tx, id, actor.userId, reason, deps.now()),
      planEntry("plan.retire", (p: AdminPlan) => ({ id: p.id, after: p, reason })),
    );
    dropPublicCache();
    return reply.send(AdminPlanSchema.parse(plan));
  });
}
