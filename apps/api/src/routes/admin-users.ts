import { AdminUserDetail, AppError, UserId, UserReasonRequest } from "@wakeel/contracts";
import { deleteSessionsForUser, platformUserDetail, suspendUser, unsuspendUser } from "@wakeel/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type AdminActor, auditAdmin, requireAdmin } from "../admin";
import type { StudioDeps } from "../studio";

/**
 * People in the Back Office (ADR-098 §5): one person's detail, suspension and forced sign-out.
 *
 * Reading needs `users.read`; every change needs `users.write`, a reason, and writes an admin audit
 * entry. Nobody acts on their own account here: suspending or signing out yourself is refused the
 * same way granting yourself access is, so an administrator cannot lock themselves out by accident.
 */

const userParam = (request: FastifyRequest): string => {
  const parsed = UserId.safeParse((request.params as { userId?: string }).userId);
  if (!parsed.success) throw new AppError("not_found");
  return parsed.data;
};

/** The target of a change, refusing the caller's own account. */
const otherUser = (request: FastifyRequest, actor: AdminActor): string => {
  const userId = userParam(request);
  if (userId === actor.userId) throw new AppError("admin_forbidden");
  return userId;
};

export async function adminUserRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  app.get("/v1/admin/users/:userId", async (request, reply) => {
    await requireAdmin(deps, request, reply, "users.read");
    const detail = await platformUserDetail(deps.db, userParam(request), deps.now());
    return reply.header("cache-control", "no-store").send(AdminUserDetail.parse(detail));
  });

  /** Suspends the account and ends every session it has. Refuses a live administrator. */
  app.post("/v1/admin/users/:userId/suspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    const { sessionsEnded } = await suspendUser(deps.db.platform, {
      userId,
      by: actor.userId,
      reason,
      now: deps.now(),
    });
    await auditAdmin(deps, request, actor, "users.write", {
      action: "user.suspend",
      targetType: "user",
      targetId: userId,
      after: { suspended: true, sessionsEnded, reason },
    });
    return reply.send({ sessionsEnded });
  });

  app.post("/v1/admin/users/:userId/unsuspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    await unsuspendUser(deps.db.platform, { userId, now: deps.now() });
    await auditAdmin(deps, request, actor, "users.write", {
      action: "user.unsuspend",
      targetType: "user",
      targetId: userId,
      after: { suspended: false, reason },
    });
    return reply.code(204).send();
  });

  /** Ends every session without suspending: the person can sign in again at once. */
  app.post("/v1/admin/users/:userId/sign-out", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    const sessionsEnded = await deleteSessionsForUser(deps.db.platform, userId);
    await auditAdmin(deps, request, actor, "users.write", {
      action: "user.sign_out",
      targetType: "user",
      targetId: userId,
      after: { sessionsEnded, reason },
    });
    return reply.send({ sessionsEnded });
  });
}
