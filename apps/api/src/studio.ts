import { type AuthService, holds, type Permission, parseKey, type SessionView, secretMatches } from "@wakeel/auth";
import { AppError, WorkspaceParams } from "@wakeel/contracts";
import type { Keyring, ObjectStore } from "@wakeel/db";
import {
  type ApiKeyRecord,
  type Database,
  findMembershipByUser,
  getApiKeyForVerification,
  type Membership,
  touchApiKey,
} from "@wakeel/db";
import type { AuditActor } from "@wakeel/telemetry";
import type { FastifyReply, FastifyRequest } from "fastify";
import { pathParams } from "./params";
import { requireSession } from "./session";

/** What Studio API routes need. Built once in main.ts and passed to every route group. */
export interface StudioDeps {
  /** Accounts created from this moment must confirm their address. Defaults to the constant above. */
  emailVerificationEnforcedFrom?: Date;
  auth: AuthService;
  studioOrigin: string;
  /** API_PUBLIC_URL: the origin providers redirect back to. */
  apiPublicUrl: string;
  db: Database;
  /** Defaults to the system clock; tests pass a fake one. */
  now: () => Date;
  /** Seals workspace secrets such as model provider keys (tasks 1.5, 6.2). */
  keyring: Keyring;
  /** Presigns uploads and downloads (task 8.1, ADR-039). */
  objectStore: ObjectStore;
  /** Keys the address hash in the admin audit trail (ADR-103). A secret: never logged or returned. */
  auditIpKey: Uint8Array;
}

export interface MemberContext {
  session: SessionView;
  workspaceId: string;
  membership: Membership;
}

export interface KeyContext {
  workspaceId: string;
  key: ApiKeyRecord;
}

/** Who is acting: a signed-in member or a workspace API key. */
export type ActorContext = ({ type: "user" } & MemberContext) | ({ type: "api_key" } & KeyContext);

/** last_used_at is written at most this often per key, so a busy key does not write on every call. */
const TOUCH_INTERVAL_MS = 60_000;

const workspaceParam = (request: FastifyRequest): string => pathParams(WorkspaceParams, request).workspaceId;

/**
 * The guard for routes only people may call (members, invitations, keys, secrets): a signed-in
 * session (with CSRF on mutations), membership in the workspace, and the permission. A workspace
 * the caller does not belong to is `not_found`, not `forbidden`, so ids cannot be probed. An API
 * key is refused with `forbidden`.
 */
/**
 * Accounts created from this moment must confirm their address before using a workspace.
 *
 * A cut-off rather than a flat rule, because of what the database actually holds: every account
 * that existed when this shipped was unverified, and not by choice — registration never sent a
 * link, so there was nothing to act on. Switching the gate on for everyone would have locked out
 * every existing user including the owner, to punish them for a bug. They keep their access and
 * can confirm whenever they like; anyone who signs up from now on gets a link and has to use it.
 *
 * Tighten this later by moving the date, once the people behind it have had the chance.
 */
export const EMAIL_VERIFICATION_ENFORCED_FROM = new Date("2026-12-01T01:50:00.000Z");

/**
 * Throws when an account held to the rule has not confirmed its address.
 *
 * The cut-off is a parameter, not a constant read from inside. A date hard-coded here was still in
 * the future the first time this ran, so the gate let everything through and the tests agreed with
 * it — a check that cannot be made to fail is not a check. Tests now set the boundary either side
 * of the account they create and watch it swing.
 */
export function requireVerifiedEmail(
  session: { user: { emailVerified: boolean }; userCreatedAt: Date },
  enforcedFrom: Date = EMAIL_VERIFICATION_ENFORCED_FROM,
): void {
  if (session.user.emailVerified) return;
  if (session.userCreatedAt < enforcedFrom) return;
  throw new AppError("email_not_verified");
}

export async function requireMember(
  deps: StudioDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  /** One permission, or several of which any one is enough. */
  permission: Permission | readonly Permission[],
): Promise<MemberContext> {
  if (request.headers.authorization !== undefined) throw new AppError("forbidden");
  const session = await requireSession(deps.auth, deps.studioOrigin, request, reply);
  requireVerifiedEmail(session, deps.emailVerificationEnforcedFrom);
  const workspaceId = workspaceParam(request);
  const membership = await deps.db.withWorkspace(workspaceId, (tx) => findMembershipByUser(tx, session.user.id));
  if (!membership) throw new AppError("not_found");
  if (![permission].flat().some((p) => holds(membership, p))) throw new AppError("forbidden");
  return { session, workspaceId, membership };
}

/**
 * The guard for routes people and automation both call. With `Authorization: Bearer wk_live_…`
 * the key must be valid, unrevoked, unexpired, belong to this workspace and carry the permission
 * as a scope; no cookie and no CSRF token are involved. Otherwise it is `requireMember`.
 */
export async function requirePermission(
  deps: StudioDeps,
  request: FastifyRequest,
  reply: FastifyReply,
  /** One permission, or several of which any one is enough. */
  permission: Permission | readonly Permission[],
): Promise<ActorContext> {
  const header = request.headers.authorization;
  if (header === undefined) return { type: "user", ...(await requireMember(deps, request, reply, permission)) };

  const presented = /^Bearer (\S+)$/.exec(header)?.[1];
  const parsed = presented === undefined ? undefined : parseKey(presented);
  if (!parsed || parsed.kind !== "workspace") throw new AppError("unauthenticated");
  const found = await deps.db.lookup.apiKeyByPrefix(parsed.prefix);
  if (!found) throw new AppError("unauthenticated");

  const now = deps.now();
  const key = await deps.db.withWorkspace(found.workspaceId, async (tx) => {
    const row = await getApiKeyForVerification(tx, found.keyId);
    if (!row || !secretMatches(parsed.secret, row.secretHash)) return undefined;
    const k = row.key;
    if (k.kind !== "workspace" || k.revokedAt !== null || (k.expiresAt !== null && k.expiresAt <= now)) {
      return undefined;
    }
    if (k.lastUsedAt === null || now.getTime() - k.lastUsedAt.getTime() >= TOUCH_INTERVAL_MS) {
      await touchApiKey(tx, k.id, now);
    }
    return k;
  });
  if (!key) throw new AppError("unauthenticated");

  // A key from workspace A answers as if B did not exist.
  const workspaceId = workspaceParam(request);
  if (workspaceId !== key.workspaceId) throw new AppError("not_found");
  if (![permission].flat().some((p) => key.scopes.includes(p))) throw new AppError("forbidden");
  return { type: "api_key", workspaceId, key };
}

/** Whether whoever asked, a member or an API key, also holds `permission`. */
export function mayAlso(ctx: ActorContext, permission: Permission): boolean {
  return ctx.type === "user" ? holds(ctx.membership, permission) : ctx.key.scopes.includes(permission);
}

/** The audit actor for a request: the signed-in user or the API key, with the client address. */
export function auditActor(ctx: MemberContext | ActorContext, request: FastifyRequest): AuditActor {
  if ("type" in ctx && ctx.type === "api_key") return { type: "api_key", id: ctx.key.id, ip: request.ip };
  return { type: "user", id: ctx.session.user.id, ip: request.ip };
}
