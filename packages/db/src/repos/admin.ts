import {
  type AdminContext,
  type AdminPermission,
  AdminRoleRecord,
  AppError,
  BUILTIN_SUPERADMIN_KEY,
  newId,
  roleWithin,
} from "@wakeel/contracts";
import { and, desc, eq, gte, isNull, lt, type SQL, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { PlatformDb } from "../client";
import { ilikeContains } from "../like";
import { adminAuditLog, adminRoles, platformAdmins } from "../schema/back-office";
import { users } from "../schema/platform";

/**
 * Platform administration (ADR-078 §§1–4).
 *
 * These are **platform** tables, like users and sessions: an administrator is a person, not a
 * workspace member, so they take the plain platform handle rather than a `Tx` inside
 * `withWorkspace`. Raw Drizzle lives here rather than in the api because that is what the
 * `no-raw-pool` rule is for.
 *
 * Nothing in this module decides access. It reads the stored facts and hands them to
 * `adminDecision` in `@wakeel/contracts`, which is the single authorization point.
 */

/**
 * Everything the authorization decision needs about one person, read from the database.
 *
 * Returns a context with `role: undefined` for anyone who is not an administrator, which is every
 * customer — so the caller gets a refusal rather than an exception, and the "not an admin" path is
 * the same shape as the "wrong permission" path.
 *
 * A revoked grant is reported as `revoked: true` with its role intact, because the audit trail
 * keeps revoked grants and the decision has to ignore them explicitly rather than by their absence.
 */
export async function loadAdminContext(db: NodePgDatabase, userId: string): Promise<AdminContext> {
  const [row] = await db
    .select({
      twoFactorEnabled: users.twoFactorEnabled,
      revokedAt: platformAdmins.revokedAt,
      roleId: adminRoles.id,
      roleKey: adminRoles.key,
      roleName: adminRoles.name,
      roleDescription: adminRoles.description,
      rolePermissions: adminRoles.permissions,
      roleIsBuiltin: adminRoles.isBuiltin,
    })
    .from(users)
    .leftJoin(platformAdmins, eq(platformAdmins.userId, users.id))
    .leftJoin(adminRoles, eq(adminRoles.id, platformAdmins.roleId))
    .where(eq(users.id, userId))
    // A live grant first, so a person who was revoked and re-granted reads as granted. The unique
    // partial index already allows only one live grant, so this orders a set of at most one.
    .orderBy(sql`${platformAdmins.revokedAt} nulls first`, desc(platformAdmins.grantedAt))
    .limit(1);

  if (row === undefined) {
    // No user row at all. Still a valid context: refused, and not an exception to handle twice.
    return { userId, twoFactorEnabled: false, role: undefined, revoked: false };
  }

  const role =
    row.roleId === null
      ? undefined
      : AdminRoleRecord.parse({
          id: row.roleId,
          key: row.roleKey,
          name: row.roleName,
          description: row.roleDescription ?? "",
          permissions: row.rolePermissions,
          isBuiltin: row.roleIsBuiltin,
        });

  return {
    userId,
    twoFactorEnabled: row.twoFactorEnabled,
    role,
    revoked: role !== undefined && row.revokedAt !== null,
  };
}

export interface AdminAuditInput {
  actorUserId: string;
  /** The permission the actor used, so the entry says by what authority and not merely by whom. */
  permission: AdminPermission;
  action: string;
  targetType: string;
  targetId?: string;
  /** The workspace the action was about, when it was about one. */
  targetWorkspaceId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  requestId?: string;
  /** HMAC-SHA256 hex of the caller's address under the deployment's key (ADR-103). Never the address. */
  ipHash?: string;
}

/**
 * Records one administrative mutation. Append-only: nothing in this module updates or deletes.
 *
 * Pass the transaction the change ran in (ADR-103): the entry and the change then commit together,
 * and an entry that cannot be written takes the change down with it. Written after the change on a
 * connection of its own, a failed entry would leave a change nobody can account for.
 *
 * `before` and `after` are passed already redacted by the caller — this function does not know
 * which fields of an arbitrary object are sensitive, so it does not pretend to. A test asserts the
 * shapes the api's writers pass.
 */
export async function appendAdminAudit(db: PlatformDb, input: AdminAuditInput): Promise<string> {
  const id = newId("aal");
  await db.insert(adminAuditLog).values({
    id,
    actorUserId: input.actorUserId,
    permission: input.permission,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId ?? null,
    targetWorkspaceId: input.targetWorkspaceId ?? null,
    before: input.before ?? null,
    after: input.after ?? null,
    requestId: input.requestId ?? null,
    ipHash: input.ipHash ?? null,
  });
  return id;
}

export interface AdminGrantRecord {
  id: string;
  userId: string;
  email: string;
  name: string;
  roleKey: string;
  roleName: string;
  twoFactorEnabled: boolean;
  grantedAt: Date;
  revokedAt: Date | null;
  note: string;
}

/** Every administrator, live grants first. The Admin Roles & Permissions module reads this. */
export async function listAdmins(db: NodePgDatabase, options: { includeRevoked?: boolean } = {}) {
  const rows = await db
    .select({
      id: platformAdmins.id,
      userId: platformAdmins.userId,
      email: users.email,
      name: users.name,
      roleKey: adminRoles.key,
      roleName: adminRoles.name,
      twoFactorEnabled: users.twoFactorEnabled,
      grantedAt: platformAdmins.grantedAt,
      revokedAt: platformAdmins.revokedAt,
      note: platformAdmins.note,
    })
    .from(platformAdmins)
    .innerJoin(users, eq(users.id, platformAdmins.userId))
    .innerJoin(adminRoles, eq(adminRoles.id, platformAdmins.roleId))
    .where(options.includeRevoked === true ? undefined : isNull(platformAdmins.revokedAt))
    .orderBy(sql`${platformAdmins.revokedAt} nulls first`, desc(platformAdmins.grantedAt));
  return rows satisfies AdminGrantRecord[];
}

/** The roles an administrator may be given. */
export async function listAdminRoles(db: NodePgDatabase): Promise<AdminRoleRecord[]> {
  const rows = await db.select().from(adminRoles).orderBy(adminRoles.key);
  return rows.map(toRole);
}

export interface GrantAdminInput {
  userId: string;
  roleKey: string;
  grantedBy: string;
  note?: string;
  /**
   * The granter's own role (ADR-103). When given, both the role being granted and the role the
   * person holds now must be within it (`roleWithin`), checked inside the transaction so a
   * concurrent change cannot slip between the check and the write. The api always passes it; only
   * the bootstrap and test seeding, which act for the deployment rather than for a person, do not.
   */
  ceiling?: AdminRoleRecord;
}

/** The role this person holds through a live grant, locked for the rest of the transaction. */
async function liveRole(db: PlatformDb, userId: string): Promise<AdminRoleRecord | undefined> {
  const [row] = await db
    .select({ role: adminRoles })
    .from(platformAdmins)
    .innerJoin(adminRoles, eq(adminRoles.id, platformAdmins.roleId))
    .where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)))
    .for("update", { of: platformAdmins })
    .limit(1);
  return row === undefined ? undefined : toRole(row.role);
}

const toRole = (r: typeof adminRoles.$inferSelect): AdminRoleRecord =>
  AdminRoleRecord.parse({
    id: r.id,
    key: r.key,
    name: r.name,
    description: r.description,
    permissions: r.permissions,
    isBuiltin: r.isBuiltin,
  });

/** Throws `admin_role_ceiling` when `role` is above `ceiling`. No ceiling means no check. */
function assertWithin(ceiling: AdminRoleRecord | undefined, role: AdminRoleRecord | undefined): void {
  if (ceiling === undefined || role === undefined) return;
  if (!roleWithin(ceiling, role)) throw new AppError("admin_role_ceiling");
}

/**
 * Makes someone an administrator, or changes their role.
 *
 * Revokes any live grant in the same transaction before inserting, because the unique partial index
 * allows only one live grant per person and because a role change must leave a trail of the role it
 * replaced rather than mutating it in place.
 *
 * Refuses to grant to an unverified address: an administrator is reached by email, and an
 * unverified one is a string somebody typed.
 */
export async function grantAdmin(db: PlatformDb, input: GrantAdminInput): Promise<string> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: users.id, emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (user === undefined) throw new AppError("not_found");
    if (!user.emailVerified) throw new AppError("email_not_verified");

    const [row] = await tx.select().from(adminRoles).where(eq(adminRoles.key, input.roleKey)).limit(1);
    if (row === undefined) throw new AppError("not_found");
    const role = toRole(row);
    assertWithin(input.ceiling, role);
    assertWithin(input.ceiling, await liveRole(tx, input.userId));

    await tx
      .update(platformAdmins)
      .set({ revokedAt: new Date(), revokedBy: input.grantedBy, updatedAt: new Date() })
      .where(and(eq(platformAdmins.userId, input.userId), isNull(platformAdmins.revokedAt)));

    const id = newId("padm");
    await tx.insert(platformAdmins).values({
      id,
      userId: input.userId,
      roleId: role.id,
      grantedBy: input.grantedBy,
      note: input.note ?? "",
    });
    return id;
  });
}

/**
 * Withdraws administrative access. The row is kept, revoked, for the audit trail.
 *
 * With a `ceiling` (the revoker's role, ADR-103) the grant being withdrawn must be within it, so
 * nobody removes an administrator who holds more than they do.
 */
export async function revokeAdmin(
  db: PlatformDb,
  userId: string,
  revokedBy: string,
  ceiling?: AdminRoleRecord,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const current = await liveRole(tx, userId);
    if (current === undefined) return false;
    assertWithin(ceiling, current);
    await tx
      .update(platformAdmins)
      .set({ revokedAt: new Date(), revokedBy, updatedAt: new Date() })
      .where(and(eq(platformAdmins.userId, userId), isNull(platformAdmins.revokedAt)));
    return true;
  });
}

/**
 * Grants `superadmin` to a verified address, once, at boot (ADR-078 §4).
 *
 * This is the only way the first administrator can exist: granting admin access needs
 * `admins.write`, which nobody holds on a fresh database, so no API route can mint it. The address
 * comes from configuration, so it is set by whoever controls deployment rather than by any
 * customer action.
 *
 * Idempotent, and a no-op when the address has no verified account yet — the next boot after that
 * person verifies will grant it. Returns what happened so the caller can log it.
 */
export async function bootstrapSuperadmin(
  db: NodePgDatabase,
  email: string,
): Promise<"granted" | "already" | "no-verified-user"> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.email, email), eq(users.emailVerified, true)))
    .limit(1);
  if (user === undefined) return "no-verified-user";

  const [live] = await db
    .select({ id: platformAdmins.id })
    .from(platformAdmins)
    .where(and(eq(platformAdmins.userId, user.id), isNull(platformAdmins.revokedAt)))
    .limit(1);
  if (live !== undefined) return "already";

  // The grant and its entry commit together, like every other administrative change (ADR-103).
  await db.transaction(async (tx) => {
    await grantAdmin(tx, {
      userId: user.id,
      roleKey: BUILTIN_SUPERADMIN_KEY,
      grantedBy: user.id,
      note: "Bootstrap grant from BOOTSTRAP_ADMIN_EMAIL.",
    });
    await appendAdminAudit(tx, {
      actorUserId: user.id,
      permission: "admins.write",
      action: "admin.bootstrap",
      targetType: "user",
      targetId: user.id,
      after: { roleKey: BUILTIN_SUPERADMIN_KEY, source: "BOOTSTRAP_ADMIN_EMAIL" },
    });
  });
  return "granted";
}

export interface AdminAuditQuery {
  actorUserId?: string;
  targetWorkspaceId?: string;
  action?: string;
  /** Inclusive. */
  from?: Date;
  /** Exclusive. */
  to?: Date;
  /** The id of the last entry of the previous page. */
  cursor?: string;
  limit?: number;
}

/**
 * The audit trail, newest first, with who acted. Read-only; there is no route that edits an entry.
 *
 * Ordered by `(created_at desc, id desc)` and resumed from a cursor that is an entry's id: the next
 * page is everything strictly after that entry in this order. A cursor made of the timestamp alone
 * would skip the rest of a tie that straddles the page boundary (two changes in one millisecond are
 * ordinary), and a JavaScript Date cannot hold the database's microseconds anyway.
 */
export async function listAdminAudit(db: PlatformDb, query: AdminAuditQuery = {}) {
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
  if (query.cursor !== undefined) {
    const [known] = await db
      .select({ id: adminAuditLog.id })
      .from(adminAuditLog)
      .where(eq(adminAuditLog.id, query.cursor))
      .limit(1);
    if (known === undefined) throw new AppError("validation_failed");
  }
  const filters = [
    query.actorUserId === undefined ? undefined : eq(adminAuditLog.actorUserId, query.actorUserId),
    query.targetWorkspaceId === undefined ? undefined : eq(adminAuditLog.targetWorkspaceId, query.targetWorkspaceId),
    query.action === undefined ? undefined : eq(adminAuditLog.action, query.action),
    query.from === undefined ? undefined : gte(adminAuditLog.createdAt, query.from),
    query.to === undefined ? undefined : lt(adminAuditLog.createdAt, query.to),
    query.cursor === undefined
      ? undefined
      : sql`(${adminAuditLog.createdAt}, ${adminAuditLog.id}) < (select c.created_at, c.id from admin_audit_log c where c.id = ${query.cursor})`,
  ].filter((f) => f !== undefined);

  const rows = await db
    .select({
      entry: adminAuditLog,
      actorName: users.name,
      actorEmail: sql<string>`${users.email}::text`,
    })
    .from(adminAuditLog)
    .innerJoin(users, eq(users.id, adminAuditLog.actorUserId))
    .where(filters.length === 0 ? undefined : and(...filters))
    .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
    .limit(limit + 1);
  return {
    entries: rows.slice(0, limit).map((r) => ({ ...r.entry, actorName: r.actorName, actorEmail: r.actorEmail })),
    hasMore: rows.length > limit,
  };
}

/**
 * What the audit filters can be set to: the actions that appear in the log, and the people who have
 * acted. Bounded, because a filter box is not the place to read the whole log.
 */
export async function listAdminAuditFacets(db: PlatformDb) {
  const actions = await db
    .selectDistinct({ action: adminAuditLog.action })
    .from(adminAuditLog)
    .orderBy(adminAuditLog.action)
    .limit(200);
  const actors = await db
    .selectDistinct({ id: users.id, name: users.name, email: sql<string>`${users.email}::text` })
    .from(adminAuditLog)
    .innerJoin(users, eq(users.id, adminAuditLog.actorUserId))
    .orderBy(users.name)
    .limit(200);
  return { actions: actions.map((a) => a.action), actors };
}

// Platform-wide reads for the Back Office ---------------------------------------------------------
//
// `users` and `workspaces` are platform tables with no RLS, so an administrator reads them through
// the platform handle. Tenant data is never read this way: anything inside a workspace still goes
// through `withWorkspace`, which is why the Back Office shows counts and names here and opens a
// tenant transaction for anything else.

export interface PlatformOverview {
  users: number;
  verifiedUsers: number;
  workspaces: number;
  activeTrials: number;
  /** ADR-106: live subscriptions paid through Polar. */
  paidSubscriptions: number;
  admins: number;
}

/** The Overview module's figures. Counts only: no customer content is read to produce them. */
export async function platformOverview(db: NodePgDatabase): Promise<PlatformOverview> {
  const result = await db.execute<{
    users: number;
    verified_users: number;
    workspaces: number;
    active_trials: number;
    paid_subscriptions: number;
    admins: number;
  }>(sql`
    select
      (select count(*)::int from users) as users,
      (select count(*)::int from users where email_verified) as verified_users,
      (select count(*)::int from workspaces) as workspaces,
      (select count(*)::int from lookup.active_trials() where ends_at > now()) as active_trials,
      (select count(*)::int from subscriptions where provider = 'polar' and status <> 'cancelled') as paid_subscriptions,
      (select count(*)::int from platform_admins where revoked_at is null) as admins
  `);
  const row = (result.rows as Record<string, number | undefined>[])[0];
  return {
    users: row?.["users"] ?? 0,
    verifiedUsers: row?.["verified_users"] ?? 0,
    workspaces: row?.["workspaces"] ?? 0,
    activeTrials: row?.["active_trials"] ?? 0,
    paidSubscriptions: row?.["paid_subscriptions"] ?? 0,
    admins: row?.["admins"] ?? 0,
  };
}

export interface PlatformActivity {
  /** The last `days` UTC days, oldest first, `YYYY-MM-DD`. */
  days: string[];
  /** Accounts created per day. */
  signups: number[];
  /** Workspaces created per day. */
  workspaces: number[];
  /** How many workspaces are on each plan, most first. */
  plans: { planKey: string; workspaces: number }[];
}

/**
 * The Overview module's activity (ADR-092): sign-ups and new workspaces per day, and workspaces per
 * plan. Platform tables only (`users`, `workspaces`): counts and plans, never anything inside a
 * workspace. Trials are a tenant table under RLS, so they are not read here; listing trials across
 * workspaces needs a security definer lookup (ADR-015 pattern) of its own.
 */
export async function platformActivity(db: NodePgDatabase, now: Date, days = 14): Promise<PlatformActivity> {
  const dayList = Array.from({ length: days }, (_, i) =>
    new Date(now.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  );
  const since = `${dayList[0]}T00:00:00Z`;
  const perDay = async (table: "users" | "workspaces") => {
    const rows = (
      await db.execute<{ day: string; n: number }>(sql`
        select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n
        from ${sql.raw(table)}
        where created_at >= ${since}::timestamptz
        group by day`)
    ).rows as { day: string; n: number }[];
    const by = new Map(rows.map((r) => [r.day, r.n]));
    return dayList.map((d) => by.get(d) ?? 0);
  };
  const plans = (
    await db.execute<{ plan: string; n: number }>(sql`
      select plan, count(*)::int as n from workspaces group by plan order by n desc, plan`)
  ).rows as { plan: string; n: number }[];
  return {
    days: dayList,
    signups: await perDay("users"),
    workspaces: await perDay("workspaces"),
    plans: plans.map((p) => ({ planKey: p.plan, workspaces: p.n })),
  };
}

/** A Postgres text[] literal of the rows' ids, for the lookup functions. */
const idArray = (rows: readonly { id: string }[]) => sql`${`{${rows.map((r) => r.id).join(",")}}`}::text[]`;

/**
 * Counts from a `lookup.*` function (ADR-098 §6). Memberships are tenant rows under forced RLS, so
 * the platform connection sees none of them; the lookup runs as app_lookup and returns counts only.
 */
async function countsBy(db: NodePgDatabase, query: ReturnType<typeof sql>): Promise<Map<string, number>> {
  const result = await db.execute<{ id: string; n: number }>(query);
  return new Map((result.rows as { id: string; n: number }[]).map((r) => [r.id, Number(r.n)]));
}

export interface PlatformListQuery {
  /** Matches an email or a name, case-insensitively. */
  search?: string;
  limit?: number;
  /** Keyset pagination: rows after this id, in id order. */
  after?: string;
}

const pageSize = (limit: number | undefined) => Math.min(Math.max(limit ?? 25, 1), 100);

/**
 * The Users search: a name or an address containing the term, as text. Served by
 * `users_email_trgm_idx` and `users_name_trgm_idx` (0037); exported so a test can ask Postgres for
 * the plan of this exact filter.
 */
export const userSearchFilter = (term: string, alias: string): SQL => {
  const a = sql.raw(alias);
  return sql`(${ilikeContains(sql`${a}.email::text`, term)} or ${ilikeContains(sql`${a}.name`, term)})`;
};

/** The Workspaces search: a name or a slug containing the term (`workspaces_*_trgm_idx`, 0037). */
export const workspaceSearchFilter = (term: string, alias: string): SQL => {
  const a = sql.raw(alias);
  return sql`(${ilikeContains(sql`${a}.name`, term)} or ${ilikeContains(sql`${a}.slug`, term)})`;
};

/**
 * The Users module. Returns the account facts an administrator needs and nothing else — no
 * password material, no session token, no two-factor secret.
 */
export async function listPlatformUsers(db: NodePgDatabase, query: PlatformListQuery = {}) {
  const limit = pageSize(query.limit);
  const search = query.search?.trim();
  const result = await db.execute<Record<string, unknown>>(sql`
    select u.id, u.email::text as email, u.name, u.email_verified, u.two_factor_enabled, u.created_at,
           u.suspended_at, u.last_sign_in_at
    from users u
    where ${search ? userSearchFilter(search, "u") : sql`true`}
      and (${query.after ?? null}::text is null or u.id > ${query.after ?? null})
    order by u.id
    limit ${limit + 1}
  `);
  const rows = result.rows as {
    id: string;
    email: string;
    name: string;
    email_verified: boolean;
    two_factor_enabled: boolean;
    created_at: Date;
    suspended_at: Date | string | null;
    last_sign_in_at: Date | string | null;
  }[];
  const page = rows.slice(0, limit);
  const counts = await countsBy(
    db,
    sql`select user_id as id, workspaces as n from lookup.user_workspace_counts(${idArray(page)})`,
  );
  return {
    users: page.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      emailVerified: r.email_verified,
      twoFactorEnabled: r.two_factor_enabled,
      createdAt: r.created_at,
      workspaceCount: counts.get(r.id) ?? 0,
      suspended: r.suspended_at !== null,
      lastSignInAt: r.last_sign_in_at === null ? null : new Date(r.last_sign_in_at),
    })),
    hasMore: rows.length > limit,
  };
}

/**
 * The Workspaces module. The trial figures come from a join rather than a per-row query, so the
 * list costs one statement however long it is.
 */
export async function listPlatformWorkspaces(db: NodePgDatabase, query: PlatformListQuery, now: Date) {
  const limit = pageSize(query.limit);
  const search = query.search?.trim();
  const result = await db.execute<Record<string, unknown>>(sql`
    select w.id, w.name, w.slug, w.plan, w.created_at, t.ends_at as trial_ends_at
    from workspaces w
    left join lookup.active_trials() t on t.workspace_id = w.id
    where ${search ? workspaceSearchFilter(search, "w") : sql`true`}
      and (${query.after ?? null}::text is null or w.id > ${query.after ?? null})
    order by w.id
    limit ${limit + 1}
  `);
  const rows = result.rows as {
    id: string;
    name: string;
    slug: string;
    plan: string;
    created_at: Date;
    trial_ends_at: Date | string | null;
  }[];
  const page = rows.slice(0, limit);
  const members = await countsBy(
    db,
    sql`select workspace_id as id, members as n from lookup.workspace_member_counts(${idArray(page)})`,
  );
  return {
    workspaces: page.map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      plan: r.plan,
      createdAt: r.created_at,
      memberCount: members.get(r.id) ?? 0,
      // The status column is a cache; the clock decides whether the trial is still running.
      trialStatus:
        r.trial_ends_at === null ? null : new Date(r.trial_ends_at).getTime() > now.getTime() ? "active" : "expired",
      trialEndsAt: r.trial_ends_at === null ? null : new Date(r.trial_ends_at),
    })),
    hasMore: rows.length > limit,
  };
}
