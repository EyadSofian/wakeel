import { BRAND } from "@wakeel/config";
import { ADMIN_PERMISSIONS, AppError, DEFAULT_TRIAL_SECONDS, WorkspaceId } from "@wakeel/contracts";
import {
  activateTrial,
  catalogPlan,
  checkTrialEligibility,
  extendTrial,
  getTrial,
  grantAdmin,
  grantEntitlement,
  listAdminAudit,
  listAdminRoles,
  listAdmins,
  listEntitlementGrants,
  listPlatformUsers,
  listPlatformWorkspaces,
  loadEntitlement,
  platformActivity,
  platformOverview,
  publishedVersion,
  revokeAdmin,
  revokeEntitlement,
  sql,
  terminateTrial,
  workspaceSubscription,
} from "@wakeel/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { auditAdmin, requireAdmin } from "../admin";
import type { StudioDeps } from "../studio";

/**
 * `/v1/admin/*` — the Back Office API (ADR-078).
 *
 * Every route calls `requireAdmin` with a specific permission. There is no route that reads the
 * caller's role and branches, and no route that takes a role, a permission or an entitlement from
 * the request: authority is decided from stored rows on the server, every time.
 *
 * Tenant data is still tenant data. Anything inside a workspace is read through `withWorkspace`
 * even for an administrator, so an admin mistake cannot read across workspaces either — the
 * platform-wide reads here return counts, names and plans only.
 *
 * Every mutation writes an audit entry naming the permission used.
 */

const ListQuery = z.object({
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  after: z.string().max(64).optional(),
});

/** Seconds, as an administrator enters them: whole hours, bounded well below the engine's cap. */
const ExtendRequest = z.object({
  hours: z
    .number()
    .int()
    .min(1)
    .max(14 * 24),
});

const TerminateRequest = z.object({ reason: z.string().trim().min(8).max(500) });

const GrantRequest = z.object({
  planKey: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/, "A plan key is lower-case letters, digits and underscores"),
  planVersion: z.number().int().min(1),
  reason: z.string().trim().min(8).max(1000),
  expiresAt: z.coerce.date().optional(),
});

const ActivateTrialRequest = z.object({
  planKey: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  hours: z
    .number()
    .int()
    .min(1)
    .max(90 * 24)
    .optional(),
});

const GrantAdminRequest = z.object({
  userId: z.string().max(64),
  roleKey: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/),
  note: z.string().trim().max(500).optional(),
});

const workspaceParam = (request: { params: unknown }): string => {
  const parsed = WorkspaceId.safeParse((request.params as { workspaceId?: string }).workspaceId);
  if (!parsed.success) throw new AppError("validation_failed");
  return parsed.data;
};

export async function adminRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  /**
   * What this administrator may do. The Back Office calls this once to decide what to render.
   *
   * It is not an authorization result — every action re-checks on the server. It needs only
   * `overview.read`, so a reader can load the shell, and it answers 403 for a customer like every
   * other administrative route.
   */
  app.get("/v1/admin/me", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "overview.read");
    return reply.header("cache-control", "no-store").send({
      userId: actor.userId,
      roleKey: actor.context.role?.key ?? null,
      roleName: actor.context.role?.name ?? null,
      permissions: actor.permissions,
      /** Sent so the catalogue is in one place; the interface must not infer it from the role. */
      allPermissions: ADMIN_PERMISSIONS,
    });
  });

  app.get("/v1/admin/overview", async (request, reply) => {
    await requireAdmin(deps, request, reply, "overview.read");
    return reply.header("cache-control", "no-store").send(await platformOverview(deps.db.platform));
  });

  /** ADR-092 operator dashboard: per-day sign-ups and workspaces, plans, trials ending soon. */
  app.get("/v1/admin/overview/activity", async (request, reply) => {
    await requireAdmin(deps, request, reply, "overview.read");
    return reply.header("cache-control", "no-store").send(await platformActivity(deps.db.platform, deps.now()));
  });

  // Users -----------------------------------------------------------------------------------------

  app.get("/v1/admin/users", async (request, reply) => {
    await requireAdmin(deps, request, reply, "users.read");
    const query = ListQuery.parse(request.query);
    return reply.header("cache-control", "no-store").send(await listPlatformUsers(deps.db.platform, query));
  });

  // Workspaces ------------------------------------------------------------------------------------

  app.get("/v1/admin/workspaces", async (request, reply) => {
    await requireAdmin(deps, request, reply, "workspaces.read");
    const query = ListQuery.parse(request.query);
    return reply.header("cache-control", "no-store").send(await listPlatformWorkspaces(deps.db.platform, query));
  });

  /**
   * One workspace's commercial state: what it is entitled to, by what, and its grant history.
   *
   * Read inside `withWorkspace`, so RLS scopes it even though the caller is an administrator.
   */
  app.get("/v1/admin/workspaces/:workspaceId", async (request, reply) => {
    await requireAdmin(deps, request, reply, "workspaces.read");
    const workspaceId = workspaceParam(request);
    const now = deps.now();
    const state = await deps.db.withWorkspace(workspaceId, async (tx) => ({
      entitlement: await loadEntitlement(tx, now),
      trial: await getTrial(tx),
      grants: await listEntitlementGrants(tx),
    }));
    // ADR-098 §4: the subscription is a platform row, read by the workspace's id.
    const subscription = (await workspaceSubscription(deps.db.platform, workspaceId)) ?? null;
    return reply.header("cache-control", "no-store").send({ ...state, subscription });
  });

  // Trials ----------------------------------------------------------------------------------------

  app.post("/v1/admin/workspaces/:workspaceId/trial", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "trials.activate");
    const workspaceId = workspaceParam(request);
    const body = ActivateTrialRequest.parse(request.body ?? {});
    // ADR-098: a trial is of a plan on sale. Before this, any key was accepted, including the
    // Back Office's old "standard" default, which is not a plan and entitled nothing.
    if ((await publishedVersion(deps.db.platform, body.planKey)) === undefined)
      throw new AppError("plan_not_on_sale", { key: body.planKey });

    // An active trial is reported before eligibility is considered. Both would refuse, but this
    // one is the specific and actionable answer: "already used its free trial" is misleading for a
    // workspace whose trial is running right now, and the ledger always says that once the first
    // activation recorded it.
    const running = await deps.db.withWorkspace(workspaceId, (tx) => getTrial(tx, "active"));
    if (running !== undefined) throw new AppError("trial_already_active");

    // Eligibility is checked against the platform ledger, which outlives the workspace, so a
    // customer cannot get a second trial by starting a new one. Every current member counts as a
    // subject: a trial belongs to the people in the workspace, not only to whoever asked for it.
    const members = await deps.db.withWorkspace(workspaceId, (tx) =>
      tx.execute<{ user_id: string }>(sql`select user_id from memberships`),
    );
    const subjects = (members.rows as { user_id: string }[]).map((r) => ({
      kind: "user" as const,
      subject: r.user_id,
    }));
    const eligibility = await checkTrialEligibility(deps.db.platform, subjects);
    if (!eligibility.eligible) throw new AppError("trial_not_eligible", { contactEmail: BRAND.contactEmail });

    const trial = await deps.db.withWorkspace(workspaceId, (tx) =>
      activateTrial(tx, {
        planKey: body.planKey,
        seconds: body.hours === undefined ? DEFAULT_TRIAL_SECONDS : body.hours * 3600,
        createdBy: actor.userId,
        subjects,
      }),
    );

    await auditAdmin(deps, request, actor, "trials.activate", {
      action: "trial.activate",
      targetType: "trial",
      targetId: trial.id,
      targetWorkspaceId: workspaceId,
      after: { planKey: trial.planKey, endsAt: trial.endsAt.toISOString() },
    });
    return reply.code(201).send(trial);
  });

  app.post("/v1/admin/workspaces/:workspaceId/trial/extend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "trials.extend");
    const workspaceId = workspaceParam(request);
    const { hours } = ExtendRequest.parse(request.body);

    const { before, after } = await deps.db.withWorkspace(workspaceId, async (tx) => {
      const current = await getTrial(tx, "active");
      if (current === undefined) throw new AppError("not_found");
      return { before: current, after: await extendTrial(tx, current.id, hours * 3600) };
    });

    await auditAdmin(deps, request, actor, "trials.extend", {
      action: "trial.extend",
      targetType: "trial",
      targetId: after.id,
      targetWorkspaceId: workspaceId,
      before: { endsAt: before.endsAt.toISOString(), extensionCount: before.extensionCount },
      after: { endsAt: after.endsAt.toISOString(), extensionCount: after.extensionCount },
    });
    return reply.send(after);
  });

  app.post("/v1/admin/workspaces/:workspaceId/trial/terminate", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "trials.terminate");
    const workspaceId = workspaceParam(request);
    const { reason } = TerminateRequest.parse(request.body);

    const ended = await deps.db.withWorkspace(workspaceId, async (tx) => {
      const current = await getTrial(tx, "active");
      if (current === undefined) throw new AppError("not_found");
      return terminateTrial(tx, current.id, { by: actor.userId, reason });
    });

    await auditAdmin(deps, request, actor, "trials.terminate", {
      action: "trial.terminate",
      targetType: "trial",
      targetId: ended.id,
      targetWorkspaceId: workspaceId,
      after: { status: ended.status, reason },
    });
    return reply.send(ended);
  });

  // Entitlement grants ----------------------------------------------------------------------------

  /**
   * Gives a workspace a plan without a payment.
   *
   * This records no transaction and creates no Paddle object. It is a grant, and the Back Office
   * shows it as one (ADR-078 §7).
   */
  app.post("/v1/admin/workspaces/:workspaceId/grants", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.grant");
    const workspaceId = workspaceParam(request);
    const body = GrantRequest.parse(request.body);
    // The exact version granted must exist and have been on sale; a draft entitles nobody.
    if ((await catalogPlan(deps.db.platform, body.planKey, body.planVersion)) === undefined)
      throw new AppError("plan_not_found");

    const grantId = await deps.db.withWorkspace(workspaceId, (tx) =>
      grantEntitlement(tx, {
        planKey: body.planKey,
        planVersion: body.planVersion,
        reason: body.reason,
        grantedBy: actor.userId,
        expiresAt: body.expiresAt,
      }),
    );

    await auditAdmin(deps, request, actor, "subscriptions.grant", {
      action: "entitlement.grant",
      targetType: "entitlement_grant",
      targetId: grantId,
      targetWorkspaceId: workspaceId,
      after: {
        planKey: body.planKey,
        planVersion: body.planVersion,
        reason: body.reason,
        expiresAt: body.expiresAt?.toISOString() ?? null,
      },
    });
    return reply.code(201).send({ id: grantId });
  });

  app.delete("/v1/admin/workspaces/:workspaceId/grants/:grantId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "subscriptions.revoke");
    const workspaceId = workspaceParam(request);
    const { grantId } = request.params as { grantId: string };

    const revoked = await deps.db.withWorkspace(workspaceId, (tx) => revokeEntitlement(tx, grantId, actor.userId));
    if (!revoked) throw new AppError("not_found");

    await auditAdmin(deps, request, actor, "subscriptions.revoke", {
      action: "entitlement.revoke",
      targetType: "entitlement_grant",
      targetId: grantId,
      targetWorkspaceId: workspaceId,
      after: { revoked: true },
    });
    return reply.code(204).send();
  });

  // Administrators and roles -----------------------------------------------------------------------

  app.get("/v1/admin/admins", async (request, reply) => {
    await requireAdmin(deps, request, reply, "admins.read");
    const includeRevoked = (request.query as { includeRevoked?: string }).includeRevoked === "true";
    const [admins, roles] = await Promise.all([
      listAdmins(deps.db.platform, { includeRevoked }),
      listAdminRoles(deps.db.platform),
    ]);
    return reply.header("cache-control", "no-store").send({ admins, roles });
  });

  /**
   * Grants or changes administrative access.
   *
   * Refuses to act on the caller's own grant. Nobody raises their own authority here, and nobody
   * removes their own — the second is as important, because an administrator who locks themselves
   * out of the last superadmin grant leaves the platform with none.
   */
  app.post("/v1/admin/admins", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "admins.write");
    const body = GrantAdminRequest.parse(request.body);
    if (body.userId === actor.userId) throw new AppError("admin_forbidden");

    const id = await grantAdmin(deps.db.platform, {
      userId: body.userId,
      roleKey: body.roleKey,
      grantedBy: actor.userId,
      note: body.note,
    });

    await auditAdmin(deps, request, actor, "admins.write", {
      action: "admin.grant",
      targetType: "user",
      targetId: body.userId,
      after: { roleKey: body.roleKey, grantId: id },
    });
    return reply.code(201).send({ id });
  });

  app.delete("/v1/admin/admins/:userId", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "admins.write");
    const { userId } = request.params as { userId: string };
    if (userId === actor.userId) throw new AppError("admin_forbidden");

    const revoked = await revokeAdmin(deps.db.platform, userId, actor.userId);
    if (!revoked) throw new AppError("not_found");

    await auditAdmin(deps, request, actor, "admins.write", {
      action: "admin.revoke",
      targetType: "user",
      targetId: userId,
      after: { revoked: true },
    });
    return reply.code(204).send();
  });

  // Audit ------------------------------------------------------------------------------------------

  app.get("/v1/admin/audit", async (request, reply) => {
    await requireAdmin(deps, request, reply, "audit.read");
    const query = z
      .object({
        actorUserId: z.string().max(64).optional(),
        targetWorkspaceId: z.string().max(64).optional(),
        limit: z.coerce.number().int().min(1).max(200).optional(),
        before: z.coerce.date().optional(),
      })
      .parse(request.query);
    return reply.header("cache-control", "no-store").send(await listAdminAudit(deps.db.platform, query));
  });
}
