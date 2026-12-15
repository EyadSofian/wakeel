import { createHmac, hkdfSync } from "node:crypto";
import { STEP_UP_SECONDS } from "@wakeel/auth";
import { type AdminContext, type AdminPermission, AppError, adminDecision, permissionsOf } from "@wakeel/contracts";
import { appendAdminAudit, loadAdminContext, type PlatformDb, type Tx } from "@wakeel/db";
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
  /** The session acting. A step-up belongs to it, not to the person (ADR-103 §5). */
  sessionId: string;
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

  return {
    userId: session.user.id,
    sessionId: session.sessionId,
    context,
    permissions: permissionsOf(context.role),
  };
}

/**
 * Asserts this session entered a two-step code in the last `STEP_UP_SECONDS` (ADR-103 §5). Called
 * by the destructive actions right after `requireAdmin`, before anything is read or changed, so a
 * refusal changes nothing and tells the Back Office to ask for the code.
 *
 * The time is compared with the api's clock, not only left to Redis's expiry, so the rule is the
 * same function of time as everything else here and a test can move the clock.
 */
export async function requireStepUp(deps: StudioDeps, actor: AdminActor): Promise<void> {
  const at = await deps.auth.steppedUpAt(actor.sessionId);
  const age = at === undefined ? Number.POSITIVE_INFINITY : deps.now().getTime() - at.getTime();
  if (!(age >= 0 && age <= STEP_UP_SECONDS * 1000)) throw new AppError("admin_step_up_required");
}

// The caller's address in the audit trail ------------------------------------------------------

/** HKDF `info` for the derived key: names its one use, so it can never equal another derived key. */
const AUDIT_IP_KEY_INFO = "wakeel/admin-audit-ip-hash/v1";

/**
 * The key audit address hashes are made with (ADR-103).
 *
 * `ADMIN_AUDIT_IP_KEY` when the deployment sets it, so it can be rotated on its own. Otherwise a
 * 32-byte key derived from `AUTH_SECRET` with HKDF-SHA256 under a label of its own: still secret,
 * still per deployment, and no deployment has to change to get keyed hashes. A derived key is not
 * the auth secret and cannot be turned back into it.
 */
export function auditIpKey(configured: string | undefined, authSecret: string): Uint8Array {
  if (configured !== undefined && configured !== "") return new Uint8Array(Buffer.from(configured));
  return new Uint8Array(hkdfSync("sha256", authSecret, new Uint8Array(0), AUDIT_IP_KEY_INFO, 32));
}

/**
 * A keyed hash of an address, for the audit trail (ADR-078 §11, ADR-103).
 *
 * Enough to tell that two actions came from the same address, and nothing more. Keyed, because the
 * IPv4 space is small enough that a plain SHA-256 of an address is reversed by trying all of them;
 * without the key, a leaked audit table no longer gives the addresses back.
 */
export function auditIpHash(key: Uint8Array, ip: string | undefined): string | undefined {
  if (ip === undefined || ip === "") return undefined;
  return createHmac("sha256", key).update(ip).digest("hex");
}

// Changes and their audit entries --------------------------------------------------------------

export interface AuditInput {
  action: string;
  targetType: string;
  targetId?: string;
  targetWorkspaceId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

/** Who is making a change, by what authority, in which request: what every entry records. */
export interface AdminCaller {
  deps: StudioDeps;
  request: FastifyRequest;
  actor: AdminActor;
  permission: AdminPermission;
}

/** Builds the entry from the change's result, so it says what actually happened. */
type Entry<T> = (result: T) => AuditInput;

async function record<T>(tx: PlatformDb, caller: AdminCaller, entry: Entry<T>, result: T): Promise<void> {
  const input = entry(result);
  await appendAdminAudit(tx, {
    actorUserId: caller.actor.userId,
    permission: caller.permission,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    targetWorkspaceId: input.targetWorkspaceId,
    before: input.before,
    after: input.after,
    requestId: caller.request.id,
    ipHash: auditIpHash(caller.deps.auditIpKey, caller.request.ip),
  });
}

/**
 * Runs an administrative change on platform rows and writes its audit entry in the same
 * transaction (ADR-103). Either both commit or neither does: a change that cannot be recorded is
 * not made.
 *
 * `before` and `after` in the entry must already be redacted — this cannot know which fields of an
 * arbitrary object are sensitive, so it does not pretend to. No caller passes a secret, a token or
 * password material, and a test asserts the shapes they pass.
 */
export function adminChange<T>(
  caller: AdminCaller,
  change: (tx: PlatformDb) => Promise<T>,
  entry: Entry<T>,
): Promise<T> {
  return caller.deps.db.platform.transaction(async (tx) => {
    const result = await change(tx);
    await record(tx, caller, entry, result);
    return result;
  });
}

/**
 * The same for a change inside one workspace: run under `withWorkspace`, so RLS still scopes the
 * change, with the platform audit entry written in that transaction. `admin_audit_log` has no RLS
 * (ADR-078 §11), so the tenant transaction may write it.
 */
export function adminWorkspaceChange<T>(
  caller: AdminCaller,
  workspaceId: string,
  change: (tx: Tx) => Promise<T>,
  entry: Entry<T>,
): Promise<T> {
  return caller.deps.db.withWorkspace(workspaceId, async (tx) => {
    const result = await change(tx);
    await record(tx, caller, entry, result);
    return result;
  });
}
