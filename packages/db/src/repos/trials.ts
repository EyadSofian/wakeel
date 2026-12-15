import { createHash } from "node:crypto";
import {
  AppError,
  DEFAULT_TRIAL_SECONDS,
  type Entitlement,
  type EntitlementInput,
  entitlementOf,
  extensionDecision,
  newId,
  type TrialRecord,
  type TrialStatus,
  trialEndsAt,
} from "@wakeel/contracts";
import { and, desc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Tx } from "../client";
import { entitlementGrants, trialGrants, trials } from "../schema/back-office";
import { workspaces } from "../schema/platform";
import { publishedVersion } from "./plans";
import { currentWorkspace } from "./scope";
import { currentSubscriptionFacts } from "./subscriptions";

/**
 * Trials and entitlement (ADR-078 §§5–7).
 *
 * `trials` and `entitlement_grants` are tenant tables, so everything that touches them takes a `Tx`
 * from `withWorkspace` and RLS does the isolation. `trial_grants` is the platform ledger that has
 * to outlive a workspace, so the eligibility check takes the platform handle.
 *
 * Every time here comes from the database's `now()` or from a `now` the caller passes from the
 * server clock. Nothing reads a time sent by a client.
 */

const toRecord = (row: typeof trials.$inferSelect): TrialRecord => ({
  id: row.id,
  workspaceId: row.workspaceId,
  planKey: row.planKey,
  ...(row.planVersion === null ? {} : { planVersion: row.planVersion }),
  status: row.status as TrialStatus,
  startedAt: row.startedAt,
  endsAt: row.endsAt,
  originalEndsAt: row.originalEndsAt,
  extendedSeconds: row.extendedSeconds,
  extensionCount: row.extensionCount,
});

/**
 * How a trial subject is recorded in the ledger.
 *
 * A hash, so the ledger holds no address. The email is lower-cased and trimmed first, because
 * `Foo@x.test` and `foo@x.test ` are the same person for the purpose of "have you had a trial".
 * Gmail-style dot and plus tricks are deliberately *not* normalised away: doing so would merge
 * genuinely different addresses at other providers, and the user-id subject already catches the
 * common case of one person coming back.
 */
export function trialSubjectHash(kind: "email" | "user", subject: string): string {
  const normalised = kind === "email" ? subject.trim().toLowerCase() : subject;
  return createHash("sha256").update(`${kind}:${normalised}`).digest("hex");
}

/** The current trial for the scoped workspace, newest first, or undefined. */
export async function getTrial(tx: Tx, status?: TrialStatus): Promise<TrialRecord | undefined> {
  const [row] = await tx
    .select()
    .from(trials)
    .where(status === undefined ? undefined : eq(trials.status, status))
    .orderBy(desc(trials.startedAt))
    .limit(1);
  return row === undefined ? undefined : toRecord(row);
}

export interface TrialEligibility {
  eligible: boolean;
  /** Why not, for the operator. Never shown verbatim to the customer. */
  reason?: string;
}

/**
 * Whether these subjects may be given a trial.
 *
 * Checked against the platform ledger, which survives deleting the workspace and starting again —
 * that is the whole point of it being a separate table keyed by a hash rather than a flag on the
 * workspace.
 */
export async function checkTrialEligibility(
  db: NodePgDatabase,
  subjects: readonly { kind: "email" | "user"; subject: string }[],
): Promise<TrialEligibility> {
  const hashes = subjects.map((s) => trialSubjectHash(s.kind, s.subject));
  if (hashes.length === 0) return { eligible: true };
  const rows = await db
    .select({ subjectHash: trialGrants.subjectHash, kind: trialGrants.subjectKind })
    .from(trialGrants)
    .where(sql`${trialGrants.subjectHash} in ${hashes}`);
  if (rows.length === 0) return { eligible: true };
  return { eligible: false, reason: `A trial has already been granted for this ${rows[0]?.kind ?? "subject"}.` };
}

export interface ActivateTrialInput {
  planKey: string;
  /** From configuration, not from a request. Defaults to the owner's 48 hours. */
  seconds?: number;
  createdBy: string;
  /** The subjects to record in the ledger, so the same person cannot come back for another. */
  subjects: readonly { kind: "email" | "user"; subject: string }[];
}

/**
 * Starts a trial for the scoped workspace.
 *
 * Concurrency: takes `select ... for update` on the workspace row first, so two simultaneous
 * activations serialise rather than both reading "no active trial". The unique partial index on
 * `trials (workspace_id) where status = 'active'` is the backstop — if the lock is ever bypassed,
 * the database still refuses the second row rather than granting two trials.
 *
 * `ends_at` is computed from the database's `now()` plus the configured duration. No caller supplies
 * a time, so a client clock cannot lengthen a trial.
 */
export async function activateTrial(tx: Tx, input: ActivateTrialInput): Promise<TrialRecord> {
  const workspaceId = (
    await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, currentWorkspace)).for("update")
  )[0]?.id;
  if (workspaceId === undefined) throw new AppError("not_found");

  const existing = await tx.select({ id: trials.id }).from(trials).where(eq(trials.status, "active")).limit(1);
  if (existing.length > 0) throw new AppError("trial_already_active");

  // The database's clock, not the application's: one source of time for a decision about access.
  //
  // A raw `execute` returns the column unparsed, so this arrives as a string rather than a Date
  // however it is typed. Coerced here, once, instead of being trusted to already be a Date.
  const clock = await tx.execute<{ now: string | Date }>(sql`select now() as now`);
  const raw = (clock.rows as { now: string | Date }[])[0]?.now;
  if (raw === undefined) throw new AppError("internal_error");
  const now = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(now.getTime())) throw new AppError("internal_error");

  const seconds = input.seconds ?? DEFAULT_TRIAL_SECONDS;
  const ends = trialEndsAt(now, seconds);
  // ADR-098 §1: the trial keeps the version on sale when it started, like any other customer.
  const planVersion = await publishedVersion(tx, input.planKey);

  const [row] = await tx
    .insert(trials)
    .values({
      id: newId("trl"),
      workspaceId: currentWorkspace,
      planKey: input.planKey,
      planVersion: planVersion ?? null,
      status: "active",
      startedAt: now,
      endsAt: ends,
      originalEndsAt: ends,
      createdBy: input.createdBy,
    })
    .returning();
  if (row === undefined) throw new AppError("internal_error");

  // The ledger is a platform table with no RLS, so it is written through the same transaction but
  // without a workspace predicate. One row per subject; a returning visitor bumps the count.
  for (const s of input.subjects) {
    const hash = trialSubjectHash(s.kind, s.subject);
    await tx.execute(sql`
      insert into trial_grants (subject_hash, subject_kind, first_granted_at, last_granted_at, grant_count)
      values (${hash}, ${s.kind}, ${now}, ${now}, 1)
      on conflict (subject_hash) do update
        set last_granted_at = ${now},
            grant_count = trial_grants.grant_count + 1,
            updated_at = ${now}
    `);
  }

  return toRecord(row);
}

/** Extends a live trial, within the bounds `extensionDecision` enforces. */
export async function extendTrial(tx: Tx, trialId: string, seconds: number): Promise<TrialRecord> {
  const [row] = await tx.select().from(trials).where(eq(trials.id, trialId)).for("update").limit(1);
  if (row === undefined) throw new AppError("not_found");

  const trial = toRecord(row);
  const decision = extensionDecision(trial, seconds);
  if (!decision.allowed) throw new AppError("trial_extension_refused", { reason: decision.reason });

  const [updated] = await tx
    .update(trials)
    .set({
      endsAt: new Date(trial.endsAt.getTime() + seconds * 1000),
      extendedSeconds: trial.extendedSeconds + seconds,
      extensionCount: trial.extensionCount + 1,
      updatedAt: new Date(),
    })
    .where(eq(trials.id, trialId))
    .returning();
  if (updated === undefined) throw new AppError("internal_error");
  return toRecord(updated);
}

/** Ends a trial early. Removes capability; deletes nothing and touches no membership. */
export async function terminateTrial(
  tx: Tx,
  trialId: string,
  input: { by: string; reason: string },
): Promise<TrialRecord> {
  const [updated] = await tx
    .update(trials)
    .set({
      status: "terminated",
      terminatedAt: new Date(),
      terminatedBy: input.by,
      terminatedReason: input.reason,
      updatedAt: new Date(),
    })
    .where(and(eq(trials.id, trialId), eq(trials.status, "active")))
    .returning();
  if (updated === undefined) throw new AppError("not_found");
  return toRecord(updated);
}

/**
 * Marks the scoped workspace's finished trials as expired.
 *
 * Reporting only. Entitlement is derived from `ends_at`, so access has already stopped whether or
 * not this has run — a stalled janitor cannot extend anyone's trial (ADR-078 §5).
 *
 * Per workspace, and it has to be. `trials` is a tenant table with forced RLS, so a sweep on the
 * platform handle sees no rows at all and silently reports zero — which is exactly what the first
 * version of this function did. The janitor pages workspace ids with `listWorkspaceIdsForSweep`
 * and calls this inside `withWorkspace` for each. Giving the sweep a role that could see across
 * tenants would mean BYPASSRLS, which this repository does not allow for anything.
 */
export async function sweepExpiredTrials(tx: Tx, now: Date): Promise<number> {
  const swept = await tx
    .update(trials)
    .set({ status: "expired", updatedAt: now })
    .where(and(eq(trials.status, "active"), lte(trials.endsAt, now)))
    .returning({ id: trials.id });
  return swept.length;
}

/**
 * Workspace ids for the janitor to sweep, in id order, one page at a time.
 *
 * `workspaces` is a platform table, so this is readable without a tenant scope; the trials
 * themselves are not, which is why the sweep is driven from here rather than from a single update.
 */
export async function listWorkspaceIdsForSweep(
  db: NodePgDatabase,
  options: { limit?: number; after?: string } = {},
): Promise<string[]> {
  const limit = Math.min(Math.max(options.limit ?? 500, 1), 2000);
  const rows = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(options.after === undefined ? undefined : gt(workspaces.id, options.after))
    .orderBy(workspaces.id)
    .limit(limit);
  return rows.map((r) => r.id);
}

/**
 * What the scoped workspace is entitled to, right now.
 *
 * Assembles the input from stored rows and hands it to the pure `entitlementOf`. There is no
 * parameter a caller could use to assert a plan: the plan key comes from the workspace row, the
 * trial and the grants, all read under RLS.
 */
export async function loadEntitlement(tx: Tx, now: Date): Promise<Entitlement> {
  const [workspace] = await tx
    .select({ plan: workspaces.plan })
    .from(workspaces)
    .where(eq(workspaces.id, currentWorkspace))
    .limit(1);
  if (workspace === undefined) throw new AppError("not_found");

  const trial = await getTrial(tx, "active");

  const grants = await tx
    .select({
      planKey: entitlementGrants.planKey,
      planVersion: entitlementGrants.planVersion,
      grantedAt: entitlementGrants.grantedAt,
      expiresAt: entitlementGrants.expiresAt,
      revokedAt: entitlementGrants.revokedAt,
    })
    .from(entitlementGrants)
    .where(isNull(entitlementGrants.revokedAt));

  const input: EntitlementInput = {
    workspacePlan: workspace.plan,
    subscription: await currentSubscriptionFacts(tx),
    trial,
    grants: grants.map((g) => ({
      planKey: g.planKey,
      planVersion: g.planVersion,
      grantedAt: g.grantedAt,
      expiresAt: g.expiresAt ?? undefined,
      revokedAt: g.revokedAt ?? undefined,
    })),
  };
  return entitlementOf(input, now);
}

export interface GrantEntitlementInput {
  planKey: string;
  planVersion: number;
  /** Required, with a length floor in the schema: an unexplained grant fails an audit. */
  reason: string;
  grantedBy: string;
  expiresAt?: Date;
}

/**
 * Gives a workspace a plan without a payment: a pilot, goodwill, or an offline-invoiced deal.
 *
 * This is **not** a payment. It writes no transaction, produces no invoice, and creates no Paddle
 * object of any kind (ADR-078 §7, ADR-077 unimplemented).
 */
export async function grantEntitlement(tx: Tx, input: GrantEntitlementInput): Promise<string> {
  const id = newId("egr");
  await tx.insert(entitlementGrants).values({
    id,
    workspaceId: currentWorkspace,
    planKey: input.planKey,
    planVersion: input.planVersion,
    reason: input.reason,
    grantedBy: input.grantedBy,
    expiresAt: input.expiresAt ?? null,
  });
  return id;
}

/** Withdraws a grant. The row is kept, revoked, because the grant happened. */
export async function revokeEntitlement(tx: Tx, grantId: string, revokedBy: string): Promise<boolean> {
  const revoked = await tx
    .update(entitlementGrants)
    .set({ revokedAt: new Date(), revokedBy, updatedAt: new Date() })
    .where(and(eq(entitlementGrants.id, grantId), isNull(entitlementGrants.revokedAt)))
    .returning({ id: entitlementGrants.id });
  return revoked.length > 0;
}

/** Every grant for the scoped workspace, newest first. The Subscriptions module reads this. */
export async function listEntitlementGrants(tx: Tx) {
  return tx.select().from(entitlementGrants).orderBy(desc(entitlementGrants.grantedAt));
}
