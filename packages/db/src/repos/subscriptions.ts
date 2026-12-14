import {
  AppError,
  newId,
  type PlanInterval,
  SUBSCRIPTION_EXPIRING_DAYS,
  SUBSCRIPTION_GRACE_DAYS,
  SUBSCRIPTION_MAX_PERIOD_DAYS,
  type Subscription,
  type SubscriptionFacts,
  type SubscriptionListQuery,
  type SubscriptionRow,
  type SubscriptionState,
  type SubscriptionStatus,
  subscriptionBlock,
} from "@wakeel/contracts";
import { and, desc, eq, ne, type SQL, sql } from "drizzle-orm";
import type { PlatformDb, Tx } from "../client";
import { subscriptions } from "../schema/back-office";
import { workspaces } from "../schema/platform";
import { workspaceSearchFilter } from "./admin";
import { pgError } from "./errors";
import { publishedVersion } from "./plans";
import { currentWorkspace } from "./scope";

/**
 * Subscriptions without a payment provider (ADR-098 §4).
 *
 * `subscriptions` is a platform table. Writes come only from the admin routes, after
 * `requireAdmin`. Reads come from those routes, from `workspaceBlock` and `loadEntitlement` for the
 * transaction's own workspace (`currentWorkspace`, so a tenant transaction cannot read another
 * workspace's row), and from the Studio for a workspace the member belongs to.
 *
 * Every change names the revision it started from, and the cached `workspaces.plan` follows the
 * subscription so existing queries keep working (ADR-078 §6).
 */

type Row = typeof subscriptions.$inferSelect;
type Db = PlatformDb;
const DAY_MS = 86_400_000;

export function toSubscription(row: Row): Subscription {
  return {
    id: row.id,
    workspaceId: row.ownerId,
    planKey: row.planKey,
    planVersion: row.planVersion,
    interval: row.interval as PlanInterval,
    status: row.status as SubscriptionStatus,
    currentPeriodStart: row.currentPeriodStart,
    currentPeriodEnd: row.currentPeriodEnd,
    suspendedAt: row.suspendedAt,
    suspendedReason: row.suspendedReason,
    cancelledAt: row.cancelledAt,
    cancelledReason: row.cancelledReason,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    provider: row.provider === "polar" ? "polar" : null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  };
}

const facts = (row: Row): SubscriptionFacts => ({
  planKey: row.planKey,
  planVersion: row.planVersion,
  status: row.status as SubscriptionStatus,
  currentPeriodEnd: row.currentPeriodEnd,
});

/** The workspace's live subscription (any status but cancelled), or undefined. */
export async function workspaceSubscription(db: Db, workspaceId: string): Promise<Subscription | undefined> {
  const [row] = await db
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerKind, "workspace"),
        eq(subscriptions.ownerId, workspaceId),
        ne(subscriptions.status, "cancelled"),
      ),
    )
    .limit(1);
  return row ? toSubscription(row) : undefined;
}

/** Every subscription the workspace has had, newest first. */
export async function workspaceSubscriptions(db: Db, workspaceId: string): Promise<Subscription[]> {
  const rows = await db
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.ownerKind, "workspace"), eq(subscriptions.ownerId, workspaceId)))
    .orderBy(desc(subscriptions.createdAt));
  return rows.map(toSubscription);
}

/** The scoped workspace's live subscription facts, for entitlement and admission. */
export async function currentSubscriptionFacts(tx: Tx): Promise<SubscriptionFacts | undefined> {
  const [row] = await tx
    .select()
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.ownerKind, "workspace"),
        sql`${subscriptions.ownerId} = ${currentWorkspace}`,
        ne(subscriptions.status, "cancelled"),
      ),
    )
    .limit(1);
  return row ? facts(row) : undefined;
}

/**
 * Why the scoped workspace may run no turns right now, or undefined (ADR-098 §4). The caller throws
 * the code with the contact address, so the message names who to ask.
 */
export async function workspaceBlock(
  tx: Tx,
  now: Date,
): Promise<"workspace_suspended" | "subscription_lapsed" | undefined> {
  return subscriptionBlock(await currentSubscriptionFacts(tx), now);
}

/** A plan key's published version, or `plan_not_on_sale`: new subscriptions only take plans on sale. */
async function onSale(tx: Db, planKey: string): Promise<number> {
  const version = await publishedVersion(tx, planKey);
  if (version === undefined) throw new AppError("plan_not_on_sale", { key: planKey });
  return version;
}

async function setCachedPlan(tx: Tx, workspaceId: string, planKey: string, now: Date): Promise<void> {
  await tx.update(workspaces).set({ plan: planKey, updatedAt: now }).where(eq(workspaces.id, workspaceId));
}

export interface CreateSubscriptionInput {
  workspaceId: string;
  planKey: string;
  interval: PlanInterval;
  periodEnd: Date;
  createdBy: string;
  now: Date;
}

/** Puts a workspace on a plan for a period. One live subscription per workspace. */
export async function createSubscription(db: Db, input: CreateSubscriptionInput): Promise<Subscription> {
  const { now } = input;
  if (
    input.periodEnd.getTime() <= now.getTime() ||
    input.periodEnd.getTime() > now.getTime() + SUBSCRIPTION_MAX_PERIOD_DAYS * DAY_MS
  ) {
    throw new AppError(
      "validation_failed",
      {},
      {
        errors: [{ path: "periodEnd", code: "range", message: "Choose an end date in the future, within three years" }],
      },
    );
  }
  try {
    return await db.transaction(async (tx) => {
      const [workspace] = await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, input.workspaceId));
      if (workspace === undefined) throw new AppError("not_found");
      const planVersion = await onSale(tx, input.planKey);
      const [row] = await tx
        .insert(subscriptions)
        .values({
          id: newId("sub"),
          ownerKind: "workspace",
          ownerId: input.workspaceId,
          planKey: input.planKey,
          planVersion,
          interval: input.interval,
          status: "active",
          currentPeriodStart: now,
          currentPeriodEnd: input.periodEnd,
          createdBy: input.createdBy,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      await setCachedPlan(tx, input.workspaceId, input.planKey, now);
      return toSubscription(row as Row);
    });
  } catch (error) {
    if (pgError(error)?.code === "23505") throw new AppError("subscription_exists", {}, { cause: error });
    throw error;
  }
}

export interface Changed {
  before: Subscription;
  after: Subscription;
}

/**
 * Applies `change` to subscription `id` at `revision`, in one transaction, after checking `allowed`.
 * Every mutation below goes through here, so the revision rule and the "what was it before" read
 * that the audit entry needs are written once.
 */
async function mutate(
  db: Db,
  id: string,
  revision: number,
  allowed: readonly SubscriptionStatus[],
  change: (tx: Tx, row: Row) => Promise<Partial<typeof subscriptions.$inferInsert>>,
  now: Date,
  /** True for the changes that belong to the payment provider when there is one. */
  polarOwned = false,
): Promise<Changed> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(subscriptions).where(eq(subscriptions.id, id)).for("update");
    if (row === undefined) throw new AppError("not_found");
    if (row.revision !== revision) throw new AppError("revision_conflict");
    if (!allowed.includes(row.status as SubscriptionStatus))
      throw new AppError("subscription_state", { status: row.status });
    // ADR-106: Polar bills a paid subscription. Changing its plan, period or end here would not
    // reach Polar, which would keep charging. Suspend and resume only stop or restart the service.
    if (row.provider !== null && polarOwned) throw new AppError("subscription_paid_through_polar");
    const set = await change(tx, row);
    const [updated] = await tx
      .update(subscriptions)
      .set({ ...set, revision: row.revision + 1, updatedAt: now })
      .where(eq(subscriptions.id, id))
      .returning();
    return { before: toSubscription(row), after: toSubscription(updated as Row) };
  });
}

/** Moves the subscription to a plan on sale now (its current version). The period is unchanged. */
export function changeSubscriptionPlan(
  db: Db,
  input: { id: string; revision: number; planKey: string; now: Date },
): Promise<Changed> {
  return mutate(
    db,
    input.id,
    input.revision,
    ["active", "suspended"],
    async (tx, row) => {
      const planVersion = await onSale(tx, input.planKey);
      await setCachedPlan(tx, row.ownerId, input.planKey, input.now);
      return { planKey: input.planKey, planVersion };
    },
    input.now,
    true,
  );
}

/**
 * Adds whole days to the period. A period that has already ended is extended from now, so an
 * extension always gives the workspace the days it says.
 */
export function extendSubscription(
  db: Db,
  input: { id: string; revision: number; days: number; now: Date },
): Promise<Changed> {
  return mutate(
    db,
    input.id,
    input.revision,
    ["active", "suspended"],
    async (_tx, row) => {
      const from = Math.max(row.currentPeriodEnd.getTime(), input.now.getTime());
      return { currentPeriodEnd: new Date(from + input.days * DAY_MS) };
    },
    input.now,
    true,
  );
}

export function suspendSubscription(
  db: Db,
  input: { id: string; revision: number; by: string; reason: string; now: Date },
): Promise<Changed> {
  return mutate(
    db,
    input.id,
    input.revision,
    ["active"],
    async () => ({ status: "suspended", suspendedAt: input.now, suspendedBy: input.by, suspendedReason: input.reason }),
    input.now,
  );
}

export function resumeSubscription(db: Db, input: { id: string; revision: number; now: Date }): Promise<Changed> {
  return mutate(
    db,
    input.id,
    input.revision,
    ["suspended"],
    async () => ({ status: "active", suspendedAt: null, suspendedBy: null, suspendedReason: null }),
    input.now,
  );
}

/** Ends the subscription now. The workspace keeps its data; its cached plan returns to free. */
export function cancelSubscription(
  db: Db,
  input: { id: string; revision: number; by: string; reason: string; now: Date },
): Promise<Changed> {
  return mutate(
    db,
    input.id,
    input.revision,
    ["active", "suspended"],
    async (tx, row) => {
      await setCachedPlan(tx, row.ownerId, "free", input.now);
      return { status: "cancelled", cancelledAt: input.now, cancelledBy: input.by, cancelledReason: input.reason };
    },
    input.now,
    true,
  );
}

/**
 * The Subscriptions list: one row per workspace with its newest subscription, its live trial and the
 * state a screen shows, filtered and keyset-paginated in one statement.
 *
 * The state is computed in SQL so it can be filtered on. It is the same rule as `subscriptionPhase`
 * in contracts, and `subscriptions.test.ts` checks the two agree at every boundary.
 */
export async function listSubscriptions(
  db: Db,
  query: SubscriptionListQuery,
  now: Date,
): Promise<{ rows: SubscriptionRow[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const result = await db.execute<Record<string, unknown>>(subscriptionListSql(query, now, limit));
  const rows = result.rows as {
    workspace_id: string;
    name: string;
    slug: string;
    state: SubscriptionState;
    trial_plan_key: string | null;
    trial_ends_at: Date | string | null;
    sub: Record<string, unknown> | null;
  }[];
  return {
    rows: rows.slice(0, limit).map((r) => ({
      workspaceId: r.workspace_id,
      workspaceName: r.name,
      workspaceSlug: r.slug,
      state: r.state,
      subscription: r.sub === null ? null : toSubscription(fromJson(r.sub)),
      trial:
        r.trial_plan_key === null || r.trial_ends_at === null
          ? null
          : { planKey: r.trial_plan_key, endsAt: new Date(r.trial_ends_at) },
    })),
    hasMore: rows.length > limit,
  };
}

/**
 * The list statement, exported so a test can ask Postgres for its plan.
 *
 * One `select` with no intermediate result, so with no filter Postgres walks `workspaces_pkey` from
 * the cursor and stops after a page. A state or plan filter is computed per row, which on its own
 * would run the newest-subscription lookup for every workspace; `candidates` first narrows the
 * workspaces to those that can match, through `subscriptions_period_idx` or the live trials. It is a
 * necessary condition only: the computed state below still decides.
 */
export function subscriptionListSql(query: SubscriptionListQuery, now: Date, limit: number): SQL {
  const search = query.search?.trim();
  const filters = [
    query.after ? sql`w.id > ${query.after}` : undefined,
    search ? workspaceSearchFilter(search, "w") : undefined,
    candidates(query, now),
    query.state ? sql`c.state = ${query.state}` : undefined,
    query.plan ? sql`c.plan_key = ${query.plan}` : undefined,
  ].filter((f): f is SQL => f !== undefined);
  return sql`
    with trial as (
      select workspace_id, plan_key, ends_at from lookup.active_trials() where ends_at > ${now}
    )
    select w.id as workspace_id, w.name, w.slug, c.state,
           t.plan_key as trial_plan_key, t.ends_at as trial_ends_at,
           case when s.id is null then null else row_to_json(s) end as sub
    from workspaces w
    left join lateral (
      select * from subscriptions s
      where s.owner_kind = 'workspace' and s.owner_id = w.id
      order by (s.status <> 'cancelled') desc, s.created_at desc
      limit 1
    ) s on true
    left join trial t on t.workspace_id = w.id
    cross join lateral (
      select
        case
          when s.id is null or s.status = 'cancelled' then
            case when t.workspace_id is not null then 'trialing' when s.id is null then 'none' else 'cancelled' end
          when s.status = 'suspended' then 'suspended'
          when s.current_period_end > ${now}::timestamptz + make_interval(days => ${SUBSCRIPTION_EXPIRING_DAYS}) then 'active'
          when s.current_period_end > ${now} then 'expiring'
          when s.current_period_end + make_interval(days => ${SUBSCRIPTION_GRACE_DAYS}) > ${now} then 'grace'
          else 'lapsed'
        end as state,
        case when s.id is not null and s.status <> 'cancelled' then s.plan_key else t.plan_key end as plan_key
    ) c
    ${filters.length > 0 ? sql`where ${sql.join(filters, sql` and `)}` : sql``}
    order by w.id
    limit ${limit + 1}
  `;
}

/** Workspaces that can be in the filtered state or on the filtered plan; undefined when every one can. */
function candidates(query: SubscriptionListQuery, now: Date): SQL | undefined {
  const holding = (cond: SQL) =>
    sql`w.id in (select owner_id from subscriptions where owner_kind = 'workspace' and ${cond})`;
  const trialing = (cond: SQL) => sql`w.id in (select workspace_id from trial where ${cond})`;
  const byState: Record<SubscriptionState, SQL | undefined> = {
    active: holding(sql`status = 'active' and current_period_end > ${now}`),
    expiring: holding(sql`status = 'active' and current_period_end > ${now}`),
    grace: holding(sql`status = 'active' and current_period_end <= ${now}`),
    lapsed: holding(sql`status = 'active' and current_period_end <= ${now}`),
    suspended: holding(sql`status = 'suspended'`),
    cancelled: holding(sql`status = 'cancelled'`),
    trialing: trialing(sql`true`),
    none: undefined,
  };
  const parts = [
    query.state ? byState[query.state] : undefined,
    query.plan
      ? sql`(${holding(sql`status <> 'cancelled' and plan_key = ${query.plan}`)} or ${trialing(sql`plan_key = ${query.plan}`)})`
      : undefined,
  ].filter((p): p is SQL => p !== undefined);
  return parts.length > 0 ? sql.join(parts, sql` and `) : undefined;
}

/** `row_to_json` gives snake_case keys and ISO strings; this is the row Drizzle would have returned. */
function fromJson(j: Record<string, unknown>): Row {
  const date = (v: unknown) => (v === null || v === undefined ? null : new Date(String(v)));
  return {
    id: String(j["id"]),
    ownerKind: String(j["owner_kind"]),
    ownerId: String(j["owner_id"]),
    planKey: String(j["plan_key"]),
    planVersion: Number(j["plan_version"]),
    interval: String(j["interval"]),
    status: String(j["status"]),
    currentPeriodStart: date(j["current_period_start"]) as Date,
    currentPeriodEnd: date(j["current_period_end"]) as Date,
    suspendedAt: date(j["suspended_at"]),
    suspendedBy: (j["suspended_by"] as string | null) ?? null,
    suspendedReason: (j["suspended_reason"] as string | null) ?? null,
    cancelledAt: date(j["cancelled_at"]),
    cancelledBy: (j["cancelled_by"] as string | null) ?? null,
    cancelledReason: (j["cancelled_reason"] as string | null) ?? null,
    revision: Number(j["revision"]),
    createdBy: (j["created_by"] as string | null) ?? null,
    createdAt: date(j["created_at"]) as Date,
    updatedAt: date(j["updated_at"]) as Date,
    provider: (j["provider"] as string | null) ?? null,
    providerSubscriptionId: (j["provider_subscription_id"] as string | null) ?? null,
    providerModifiedAt: date(j["provider_modified_at"]),
    cancelAtPeriodEnd: j["cancel_at_period_end"] === true,
    providerCustomerId: (j["provider_customer_id"] as string | null) ?? null,
  };
}
