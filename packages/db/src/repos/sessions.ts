import { and, eq, isNotNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PlatformDb } from "../client";
import { accounts, sessions, users } from "../schema/platform";

/**
 * Session rows for the account lifecycle (ADR-066 §2.5).
 *
 * Sessions are platform-level, like users: they belong to a person, not to a workspace, so these
 * take the plain platform handle rather than a `Tx` inside `withWorkspace`. Raw drizzle lives here
 * rather than in `packages/auth` because that is what the `no-raw-pool` rule is for.
 */

/**
 * Deletes every session belonging to a user and returns how many went.
 *
 * Used after a password reset: a session stolen before the reset must not outlive the password it
 * was taken with. better-auth does not do this itself, and a reset happens while signed out, so
 * there is no session to act through.
 */
export async function deleteSessionsForUser(db: PlatformDb, userId: string): Promise<number> {
  const removed = await db.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id });
  return removed.length;
}

/** Counts a user's live session rows. Expired rows are included; expiry is enforced on read. */
export async function countSessionsForUser(db: NodePgDatabase, userId: string): Promise<number> {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  return rows.length;
}

/**
 * Whether two-factor is actually in force for an account (ADR-066 §D).
 *
 * This reads `users.two_factor_enabled`, the same flag sign-in enforces, and deliberately not the
 * existence of a `two_factors` row. Enrolment writes that row before any code has been verified,
 * so a row means "someone began setting this up", not "this account is protected". Reporting the
 * row would tell a person who opened the enrolment dialog and closed it again that two-factor was
 * on while sign-in still accepted their password alone — claiming a protection that is not there,
 * which is worse than reporting none.
 *
 * Reads one boolean. The secret and the backup codes are never read outside better-auth.
 */
export async function hasTwoFactor(db: NodePgDatabase, userId: string): Promise<boolean> {
  const rows = await db.select({ enabled: users.twoFactorEnabled }).from(users).where(eq(users.id, userId));
  return rows[0]?.enabled ?? false;
}

/**
 * Whether the account can sign in with a password. Accounts made with "Continue with Google" have
 * none, so a step that asks for the password again has to prove the person another way.
 */
export async function hasPassword(db: NodePgDatabase, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "credential"), isNotNull(accounts.password)))
    .limit(1);
  return rows.length > 0;
}
