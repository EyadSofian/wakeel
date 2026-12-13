import { type AdminUserDetail, AppError, type SignInMethod } from "@wakeel/contracts";
import { and, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Database, PlatformDb } from "../client";
import { platformAdmins } from "../schema/back-office";
import { accounts, memberships, sessions, users, workspaces } from "../schema/platform";

/**
 * People in the Back Office (ADR-098 §5).
 *
 * `users`, `sessions` and `accounts` are platform tables (ADR-015). Nothing here selects a
 * password, a token, a two-factor secret or a session id: the detail is counts, flags, provider
 * names and dates. A person's role in each workspace is a tenant row, read inside `withWorkspace`
 * for each workspace `lookup.user_workspace_ids` names.
 */

const METHOD: Record<string, SignInMethod> = { credential: "password", google: "google" };

/** One person's account facts for the Back Office detail. `not_found` when there is no such user. */
export async function platformUserDetail(db: Database, userId: string, now: Date): Promise<AdminUserDetail> {
  const [user] = await db.platform.select().from(users).where(eq(users.id, userId)).limit(1);
  if (user === undefined) throw new AppError("not_found");

  const providers = await db.platform
    .select({ providerId: accounts.providerId })
    .from(accounts)
    .where(eq(accounts.userId, userId));
  const [live] = await db.platform
    .select({ n: sql<number>`count(*)::int` })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now)));
  const [admin] = await db.platform
    .select({ id: platformAdmins.id })
    .from(platformAdmins)
    .where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)))
    .limit(1);

  const ids = await db.lookup.userWorkspaceIds(userId);
  const rows =
    ids.length === 0
      ? []
      : await db.platform
          .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, plan: workspaces.plan })
          .from(workspaces)
          .where(inArray(workspaces.id, ids));
  const withRoles = await Promise.all(
    rows.map(async (w) => {
      const [m] = await db.withWorkspace(w.id, (tx) =>
        tx.select({ role: memberships.role }).from(memberships).where(eq(memberships.userId, userId)).limit(1),
      );
      return { ...w, role: m?.role ?? "member" };
    }),
  );

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    emailVerified: user.emailVerified,
    twoFactorEnabled: user.twoFactorEnabled,
    createdAt: user.createdAt,
    lastSignInAt: user.lastSignInAt,
    suspendedAt: user.suspendedAt,
    suspendedReason: user.suspendedReason,
    isAdmin: admin !== undefined,
    signInMethods: [...new Set(providers.map((p) => METHOD[p.providerId] ?? "other"))],
    liveSessions: Number(live?.n ?? 0),
    workspaces: withRoles.sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * Suspends a person: marks the account and deletes every session it has, in one transaction, so no
 * session survives the suspension. Sign-in is refused from then on by the session-create hook.
 * Refuses a live administrator: their grant is revoked first, deliberately, in its own step.
 */
export async function suspendUser(
  db: PlatformDb,
  input: { userId: string; by: string; reason: string; now: Date },
): Promise<{ sessionsEnded: number }> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ suspendedAt: users.suspendedAt })
      .from(users)
      .where(eq(users.id, input.userId))
      .for("update");
    if (user === undefined) throw new AppError("not_found");
    if (user.suspendedAt !== null) throw new AppError("user_state", { state: "suspended" });
    const [admin] = await tx
      .select({ id: platformAdmins.id })
      .from(platformAdmins)
      .where(and(eq(platformAdmins.userId, input.userId), isNull(platformAdmins.revokedAt)))
      .limit(1);
    if (admin !== undefined) throw new AppError("user_is_admin");

    await tx
      .update(users)
      .set({ suspendedAt: input.now, suspendedBy: input.by, suspendedReason: input.reason, updatedAt: input.now })
      .where(eq(users.id, input.userId));
    const ended = await tx.delete(sessions).where(eq(sessions.userId, input.userId)).returning({ id: sessions.id });
    return { sessionsEnded: ended.length };
  });
}

/** Lifts a suspension. Creates nothing: the person signs in again. */
export async function unsuspendUser(db: PlatformDb, input: { userId: string; now: Date }): Promise<void> {
  const updated = await db
    .update(users)
    .set({ suspendedAt: null, suspendedBy: null, suspendedReason: null, updatedAt: input.now })
    .where(and(eq(users.id, input.userId), isNotNull(users.suspendedAt)))
    .returning({ id: users.id });
  if (updated.length > 0) return;
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.id, input.userId)).limit(1);
  throw exists ? new AppError("user_state", { state: "active" }) : new AppError("not_found");
}

/** Whether this person is suspended. The session hooks and every session read ask this. */
export async function isUserSuspended(db: NodePgDatabase, userId: string): Promise<boolean> {
  const [row] = await db.select({ at: users.suspendedAt }).from(users).where(eq(users.id, userId)).limit(1);
  return row?.at != null;
}

/** Records a new session as the person's last sign-in. */
export async function recordSignIn(db: NodePgDatabase, userId: string, now: Date): Promise<void> {
  await db.update(users).set({ lastSignInAt: now }).where(eq(users.id, userId));
}
