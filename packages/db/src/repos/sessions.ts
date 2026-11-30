import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { sessions, twoFactors } from "../schema/platform";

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
export async function deleteSessionsForUser(db: NodePgDatabase, userId: string): Promise<number> {
  const removed = await db.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id });
  return removed.length;
}

/** Counts a user's live session rows. Expired rows are included; expiry is enforced on read. */
export async function countSessionsForUser(db: NodePgDatabase, userId: string): Promise<number> {
  const rows = await db.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
  return rows.length;
}

/**
 * Whether an account has a two-factor enrolment (ADR-066 §D). Selects the id only: the secret and
 * the backup codes are never read outside better-auth.
 */
export async function hasTwoFactor(db: NodePgDatabase, userId: string): Promise<boolean> {
  const rows = await db.select({ id: twoFactors.id }).from(twoFactors).where(eq(twoFactors.userId, userId));
  return rows.length > 0;
}
