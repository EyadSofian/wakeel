import { createHash } from "node:crypto";
import { type AdminContext, type AdminPermission, AppError, adminDecision, permissionsOf } from "@wakeel/contracts";
import { appendAdminAudit, loadAdminContext } from "@wakeel/db";
import type { FastifyReply, FastifyRequest } from "fastify";
import { requireSession } from "./session";
import { requireVerifiedEmail, type StudioDeps } from "./studio";

/**
 * The guard for every `/v1/admin/*` route (ADR-078 §§1–3).
 *
 * There is one of these and every administrative route calls it with a specific permission. It is
 * the only place administrative access is decided on the request path, and it decides from stored
 * rows alone: the session's user id, that user's `platform_admins` grant, and their two-factor
 * flag. Nothing in a header, a body or a cookie contributes, so there is no administrative claim a
 * client can forge and no client-side role to change.
 *
 * It also runs the ordinary session checks first — a valid session, the Studio origin, the CSRF
 * token on a mutation, and the email-verification gate — so an administrator is not exempt from
 * anything a customer has to satisfy.
 */

export interface AdminActor {
  userId: string;
  context: AdminContext;
  /** Expanded for the interface to decide what to render. Never the authority. */
  permissions: AdminPermission[];
}

/**
 * Asserts this request may perform `permission`, and returns who is doing it.
 *
 * Throws `admin_forbidden` for anyone who is not an administrator or whose role lacks the
 * permission — the same answer for both, so a signed-in customer cannot learn whether a grant
 * exists for them. Throws `admin_mfa_required` only for a real administrator who has not enrolled.
 */
export async function requireAdmin(
  deps: StudioDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  permission: AdminPermission,
): Promise<AdminActor> {
  // An API key must never reach an administrative route: keys are workspace-scoped automation
  // credentials, and administration is a person acting across workspaces.
  if (request.headers.authorization !== undefined) throw new AppError("admin_forbidden");

  const session = await requireSession(deps.auth, deps.studioOrigin, request, reply);
  requireVerifiedEmail(session, deps.emailVerificationEnforcedFrom);

  const context = await loadAdminContext(deps.db.platform, session.user.id);
  const decision = adminDecision(context, permission);
  if (!decision.allowed) throw new AppError(decision.code);

  return { userId: session.user.id, context, permissions: permissionsOf(context.role) };
}

/**
 * A hash of the caller's address, for the audit trail.
 *
 * Stored instead of the address itself: enough to correlate two actions, not a retained
 * identifier for a person (ADR-078 §11).
 */
export function ipHashOf(request: FastifyRequest): string | undefined {
  const ip = request.ip;
  if (typeof ip !== "string" || ip === "") return undefined;
  return createHash("sha256").update(ip).digest("hex");
}

export interface AuditInput {
  action: string;
  targetType: string;
  targetId?: string;
  targetWorkspaceId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

/**
 * Records an administrative mutation against the actor and the permission they used.
 *
 * `before` and `after` are written by the caller and must already be redacted — this helper cannot
 * know which fields of an arbitrary object are sensitive, so it does not pretend to. No caller
 * passes a secret, a token or password material, and a test asserts the shapes they pass.
 */
export async function auditAdmin(
  deps: StudioDeps,
  request: FastifyRequest,
  actor: AdminActor,
  permission: AdminPermission,
  input: AuditInput,
): Promise<void> {
  await appendAdminAudit(deps.db.platform, {
    actorUserId: actor.userId,
    permission,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    targetWorkspaceId: input.targetWorkspaceId,
    before: input.before,
    after: input.after,
    requestId: request.id,
    ipHash: ipHashOf(request),
  });
}
