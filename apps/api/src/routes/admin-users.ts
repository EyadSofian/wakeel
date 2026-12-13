import { AdminUserDetail, AppError, SessionsEnded, UserParams, UserReasonRequest } from "@wakeel/contracts";
import { deleteSessionsForUser, platformUserDetail, suspendUser, unsuspendUser } from "@wakeel/db";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { type AdminActor, adminChange, requireAdmin, requireStepUp } from "../admin";
import { pathParams } from "../params";
import type { StudioDeps } from "../studio";

/**
 * People in the Back Office (ADR-098 §5): one person's detail, suspension and forced sign-out.
 *
 * Reading needs `users.read`; every change needs `users.write`, a reason, and writes an admin audit
 * entry. Nobody acts on their own account here: suspending or signing out yourself is refused the
 * same way granting yourself access is, so an administrator cannot lock themselves out by accident.
 * Each change and its audit entry commit in one transaction (ADR-103).
 */

/** The target of a change, refusing the caller's own account. */
const otherUser = (request: FastifyRequest, actor: AdminActor): string => {
  const { userId } = pathParams(UserParams, request);
  if (userId === actor.userId) throw new AppError("admin_forbidden");
  return userId;
};

export async function adminUserRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  app.get("/v1/admin/users/:userId", async (request, reply) => {
    await requireAdmin(deps, request, reply, "users.read");
    const detail = await platformUserDetail(deps.db, pathParams(UserParams, request).userId, deps.now());
    return reply.header("cache-control", "no-store").send(AdminUserDetail.parse(detail));
  });

  /** Suspends the account and ends every session it has. Refuses a live administrator. */
  app.post("/v1/admin/users/:userId/suspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    await requireStepUp(deps, actor);
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    const { sessionsEnded } = await adminChange(
      { deps, request, actor, permission: "users.write" },
      (tx) => suspendUser(tx, { userId, by: actor.userId, reason, now: deps.now() }),
      (r) => ({
        action: "user.suspend",
        targetType: "user",
        targetId: userId,
        after: { suspended: true, sessionsEnded: r.sessionsEnded, reason },
      }),
    );
    return reply.send(SessionsEnded.parse({ sessionsEnded }));
  });

  app.post("/v1/admin/users/:userId/unsuspend", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    await requireStepUp(deps, actor);
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    await adminChange(
      { deps, request, actor, permission: "users.write" },
      (tx) => unsuspendUser(tx, { userId, now: deps.now() }),
      () => ({ action: "user.unsuspend", targetType: "user", targetId: userId, after: { suspended: false, reason } }),
    );
    return reply.code(204).send();
  });

  /** Ends every session without suspending: the person can sign in again at once. */
  app.post("/v1/admin/users/:userId/sign-out", async (request, reply) => {
    const actor = await requireAdmin(deps, request, reply, "users.write");
    const userId = otherUser(request, actor);
    const { reason } = UserReasonRequest.parse(request.body);
    const sessionsEnded = await adminChange(
      { deps, request, actor, permission: "users.write" },
      (tx) => deleteSessionsForUser(tx, userId),
      (n) => ({ action: "user.sign_out", targetType: "user", targetId: userId, after: { sessionsEnded: n, reason } }),
    );
    return reply.send(SessionsEnded.parse({ sessionsEnded }));
  });
}
