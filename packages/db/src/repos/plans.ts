import {
  type AdminPlan,
  AppError,
  type CreatePlanRequest,
  MAX_PLAN_KEYS,
  newId,
  PlanCapabilities,
  type PlanDraftBody,
  type PlanFamily,
  PlanLimits,
  type PlanPrices,
  type PlanStatus,
  type PublicPlan,
} from "@wakeel/contracts";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { Tx } from "../client";
import { planPrices, plans } from "../schema/back-office";
import { pgError } from "./errors";

/**
 * The plan catalogue (ADR-078 §6, ADR-098 §1).
 *
 * `plans` and `plan_prices` are platform tables: the catalogue belongs to nobody's workspace. They
 * are written only from the admin routes, which have already passed `requireAdmin`, and read from
 * those routes, the public plans endpoint and entitlement.
 *
 * The rules that make plan history answerable live here, in one place:
 * - only a draft is ever updated or deleted; a published or retired row is never changed, except
 *   for the status move publishing or retiring makes;
 * - at most one draft and one published version per key (two partial unique indexes back this);
 * - every draft edit bumps `revision`, and an edit must name the revision it started from.
 */

type PlanRow = typeof plans.$inferSelect;
type PriceRow = typeof planPrices.$inferSelect;
type Db = NodePgDatabase | Tx;

const UNIQUE_VIOLATION = "23505";

function toPrices(rows: readonly PriceRow[]): PlanPrices | null {
  const monthly = rows.find((r) => r.interval === "monthly");
  if (monthly === undefined) return null;
  const annual = rows.find((r) => r.interval === "annual");
  const price = (r: PriceRow) => ({ amountCents: r.amountCents, contactSales: r.isContactSales });
  return { currency: monthly.currency, monthly: price(monthly), annual: annual ? price(annual) : null };
}

function toAdminPlan(row: PlanRow, prices: readonly PriceRow[]): AdminPlan {
  return {
    id: row.id,
    key: row.key,
    version: row.version,
    status: row.status as PlanStatus,
    revision: row.revision,
    name: row.name,
    nameAr: row.nameAr,
    description: row.description,
    descriptionAr: row.descriptionAr,
    // Parsed on read: a row that does not parse is a catalogue error and fails loudly here.
    limits: PlanLimits.parse(row.limits),
    capabilities: PlanCapabilities.parse(row.capabilities),
    isPublic: row.isPublic,
    sortOrder: row.sortOrder,
    prices: toPrices(prices),
    publishedAt: row.publishedAt,
    publishedBy: row.publishedBy,
    retiredAt: row.retiredAt,
    retiredBy: row.retiredBy,
    retiredReason: row.retiredReason,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

async function withPrices(db: Db, rows: readonly PlanRow[]): Promise<AdminPlan[]> {
  if (rows.length === 0) return [];
  const prices = await db
    .select()
    .from(planPrices)
    .where(
      inArray(
        planPrices.planId,
        rows.map((r) => r.id),
      ),
    );
  return rows.map((r) =>
    toAdminPlan(
      r,
      prices.filter((p) => p.planId === r.id),
    ),
  );
}

/** One row per plan key, on-sale first by sort order, then the rest by key. */
export async function listPlanFamilies(db: NodePgDatabase): Promise<PlanFamily[]> {
  const rows = await db.select().from(plans).orderBy(asc(plans.key), desc(plans.version));
  const all = await withPrices(db, rows);
  const byKey = new Map<string, AdminPlan[]>();
  for (const plan of all) byKey.set(plan.key, [...(byKey.get(plan.key) ?? []), plan]);

  const families = [...byKey.entries()].map(([key, versions]): PlanFamily => {
    const latest = versions[0] as AdminPlan;
    return {
      key,
      published: versions.find((v) => v.status === "published") ?? null,
      draft: versions.find((v) => v.status === "draft") ?? null,
      latest,
      versionCount: versions.length,
    };
  });
  const order = (f: PlanFamily) => (f.published ?? f.draft ?? f.latest).sortOrder;
  return families.sort((a, b) => {
    const onSale = Number(b.published !== null) - Number(a.published !== null);
    return onSale !== 0 ? onSale : order(a) - order(b) || a.key.localeCompare(b.key);
  });
}

/** Every version of one key, newest first. */
export async function planHistory(db: NodePgDatabase, key: string): Promise<AdminPlan[]> {
  const rows = await db.select().from(plans).where(eq(plans.key, key)).orderBy(desc(plans.version));
  if (rows.length === 0) throw new AppError("plan_not_found");
  return withPrices(db, rows);
}

export async function getPlanVersion(db: Db, id: string): Promise<AdminPlan> {
  const [row] = await db.select().from(plans).where(eq(plans.id, id)).limit(1);
  if (row === undefined) throw new AppError("plan_not_found");
  const [plan] = await withPrices(db, [row]);
  return plan as AdminPlan;
}

function columnsOf(body: PlanDraftBody) {
  return {
    name: body.name,
    nameAr: body.nameAr,
    description: body.description,
    descriptionAr: body.descriptionAr,
    // Parsed again here, not only at the route: the repository is the last line before storage.
    limits: PlanLimits.parse(body.limits),
    capabilities: PlanCapabilities.parse(body.capabilities),
    isPublic: body.isPublic,
    sortOrder: body.sortOrder,
  };
}

async function writePrices(tx: Tx, planId: string, prices: PlanPrices, now: Date): Promise<void> {
  await tx.delete(planPrices).where(eq(planPrices.planId, planId));
  const rows = [
    { interval: "monthly", price: prices.monthly },
    ...(prices.annual ? [{ interval: "annual", price: prices.annual }] : []),
  ];
  await tx.insert(planPrices).values(
    rows.map((r) => ({
      id: newId("ppr"),
      planId,
      interval: r.interval,
      amountCents: r.price.amountCents,
      currency: prices.currency,
      isContactSales: r.price.contactSales,
      createdAt: now,
      updatedAt: now,
    })),
  );
}

/** Creates a new plan key as version 1, a draft. */
export async function createPlan(
  db: NodePgDatabase,
  input: CreatePlanRequest,
  createdBy: string,
  now: Date,
): Promise<AdminPlan> {
  return db.transaction(async (tx) => {
    // Serialise key creation so the cap and the "taken" check cannot both pass for two requests.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('plans:create'))`);
    const [taken] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.key, input.key)).limit(1);
    if (taken) throw new AppError("plan_key_taken", { key: input.key });
    const counted = await tx.execute<{ n: number }>(sql`select count(distinct key)::int as n from plans`);
    if (((counted.rows[0] as { n: number } | undefined)?.n ?? 0) >= MAX_PLAN_KEYS) {
      throw new AppError("plan_catalog_full", { limit: String(MAX_PLAN_KEYS) });
    }

    const id = newId("pln");
    await tx.insert(plans).values({
      id,
      key: input.key,
      version: 1,
      status: "draft",
      ...columnsOf(input),
      createdBy,
      createdAt: now,
      updatedAt: now,
    });
    await writePrices(tx, id, input.prices, now);
    return getPlanVersion(tx, id);
  });
}

/**
 * Starts the next version of a key as a draft, copied from its newest version with its prices.
 * Refuses when a draft already exists, so edits are never split across two drafts.
 */
export async function createPlanDraft(
  db: NodePgDatabase,
  key: string,
  createdBy: string,
  now: Date,
): Promise<AdminPlan> {
  try {
    return await db.transaction(async (tx) => {
      const [newest] = await tx.select().from(plans).where(eq(plans.key, key)).orderBy(desc(plans.version)).limit(1);
      if (newest === undefined) throw new AppError("plan_not_found");
      if (newest.status === "draft") throw new AppError("plan_draft_exists", { key });

      const id = newId("pln");
      await tx.insert(plans).values({
        id,
        key,
        version: newest.version + 1,
        status: "draft",
        name: newest.name,
        nameAr: newest.nameAr,
        description: newest.description,
        descriptionAr: newest.descriptionAr,
        limits: newest.limits,
        capabilities: newest.capabilities,
        isPublic: newest.isPublic,
        sortOrder: newest.sortOrder,
        createdBy,
        createdAt: now,
        updatedAt: now,
      });
      const prices = await tx.select().from(planPrices).where(eq(planPrices.planId, newest.id));
      const copied = toPrices(prices);
      if (copied) await writePrices(tx, id, copied, now);
      return getPlanVersion(tx, id);
    });
  } catch (error) {
    // Two administrators starting a version at once: the draft index lets one through.
    if (pgError(error)?.code === UNIQUE_VIOLATION) throw new AppError("plan_draft_exists", { key }, { cause: error });
    throw error;
  }
}

/** Why an update or delete of `id` at `revision` matched no row, as the error to show. */
async function explainMiss(tx: Tx, id: string): Promise<never> {
  const [row] = await tx.select({ status: plans.status }).from(plans).where(eq(plans.id, id)).limit(1);
  if (row === undefined) throw new AppError("plan_not_found");
  if (row.status !== "draft") throw new AppError("plan_not_editable");
  throw new AppError("revision_conflict");
}

/** Replaces a draft's contents. The caller names the revision it edited (If-Match). */
export async function updatePlanDraft(
  db: NodePgDatabase,
  id: string,
  revision: number,
  body: PlanDraftBody,
  now: Date,
): Promise<AdminPlan> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(plans)
      .set({ ...columnsOf(body), revision: sql`${plans.revision} + 1`, updatedAt: now })
      .where(and(eq(plans.id, id), eq(plans.status, "draft"), eq(plans.revision, revision)))
      .returning({ id: plans.id });
    if (updated.length === 0) return explainMiss(tx, id);
    await writePrices(tx, id, body.prices, now);
    return getPlanVersion(tx, id);
  });
}

/** Deletes a draft. Nothing else in the catalogue can be deleted. */
export async function deletePlanDraft(db: NodePgDatabase, id: string, revision: number): Promise<AdminPlan> {
  return db.transaction(async (tx) => {
    const before = await getPlanVersion(tx, id);
    const deleted = await tx
      .delete(plans)
      .where(and(eq(plans.id, id), eq(plans.status, "draft"), eq(plans.revision, revision)))
      .returning({ id: plans.id });
    if (deleted.length === 0) return explainMiss(tx, id);
    return before;
  });
}

export interface PublishResult {
  published: AdminPlan;
  /** The version this one replaced on sale, now retired; null for a key's first publish. */
  superseded: AdminPlan | null;
}

/**
 * Puts a draft on sale. In one transaction, the key's published version (if any) becomes retired
 * and the draft becomes published, so the pricing page never sees zero or two versions of a key.
 */
export async function publishPlan(
  db: NodePgDatabase,
  id: string,
  revision: number,
  publishedBy: string,
  now: Date,
): Promise<PublishResult> {
  return db.transaction(async (tx) => {
    const [draft] = await tx
      .select()
      .from(plans)
      .where(and(eq(plans.id, id), eq(plans.status, "draft"), eq(plans.revision, revision)))
      .for("update");
    if (draft === undefined) return explainMiss(tx, id);
    const draftPlan = await getPlanVersion(tx, id);
    // A draft stored before prices were required cannot go on sale without one.
    if (draftPlan.prices === null) {
      throw new AppError(
        "validation_failed",
        {},
        { errors: [{ path: "prices.monthly", code: "required", message: "Set a monthly price before publishing" }] },
      );
    }

    const superseded = await tx
      .update(plans)
      .set({ status: "retired", retiredAt: now, retiredBy: publishedBy, updatedAt: now })
      .where(and(eq(plans.key, draft.key), eq(plans.status, "published")))
      .returning({ id: plans.id });
    await tx
      .update(plans)
      .set({ status: "published", publishedAt: now, publishedBy, updatedAt: now })
      .where(eq(plans.id, id));

    return {
      published: await getPlanVersion(tx, id),
      superseded: superseded[0] ? await getPlanVersion(tx, superseded[0].id) : null,
    };
  });
}

/** Takes a key off sale. Workspaces on it keep their version's limits (ADR-098 §1). */
export async function retirePlan(
  db: NodePgDatabase,
  id: string,
  retiredBy: string,
  reason: string,
  now: Date,
): Promise<AdminPlan> {
  return db.transaction(async (tx) => {
    const retired = await tx
      .update(plans)
      .set({ status: "retired", retiredAt: now, retiredBy, retiredReason: reason, updatedAt: now })
      .where(and(eq(plans.id, id), eq(plans.status, "published")))
      .returning({ id: plans.id });
    if (retired.length === 0) {
      const [row] = await tx.select({ id: plans.id }).from(plans).where(eq(plans.id, id)).limit(1);
      throw new AppError(row ? "plan_not_published" : "plan_not_found");
    }
    return getPlanVersion(tx, id);
  });
}

/** What is on sale: published and public, in sort order. The public plans endpoint reads this. */
export async function listPublicPlans(db: NodePgDatabase): Promise<PublicPlan[]> {
  const rows = await db
    .select()
    .from(plans)
    .where(and(eq(plans.status, "published"), eq(plans.isPublic, true)))
    .orderBy(asc(plans.sortOrder), asc(plans.key));
  const all = await withPrices(db, rows);
  return all.flatMap((p): PublicPlan[] =>
    // A published plan without a price is not shown rather than shown as free.
    p.prices === null
      ? []
      : [
          {
            key: p.key,
            version: p.version,
            name: p.name,
            nameAr: p.nameAr,
            description: p.description,
            descriptionAr: p.descriptionAr,
            limits: p.limits,
            capabilities: p.capabilities,
            prices: p.prices,
          },
        ],
  );
}

/**
 * The catalogue row entitlement applies for `key` (ADR-098 §1).
 *
 * With a version, exactly that version, whatever its status: a customer keeps the version they are
 * on after a newer one is published or the key is retired. Without one, the published version, else
 * the newest version that was ever on sale. Drafts never entitle anyone.
 */
export async function catalogPlan(
  tx: Db,
  key: string,
  version: number | undefined,
): Promise<{ limits: PlanLimits; capabilities: PlanCapabilities } | undefined> {
  const [row] = await tx
    .select({ limits: plans.limits, capabilities: plans.capabilities })
    .from(plans)
    .where(
      and(
        eq(plans.key, key),
        ne(plans.status, "draft"),
        version === undefined ? undefined : eq(plans.version, version),
      ),
    )
    .orderBy(sql`(${plans.status} = 'published') desc`, desc(plans.version))
    .limit(1);
  if (row === undefined) return undefined;
  const limits = PlanLimits.safeParse(row.limits);
  // A stored plan whose limits do not parse is a catalogue error: refuse loudly rather than
  // silently letting everything through.
  if (!limits.success) throw new AppError("internal_error", {}, { detail: `plan ${key} limits invalid` });
  return { limits: limits.data, capabilities: PlanCapabilities.parse(row.capabilities) };
}

/** The published version number of `key`, or undefined when it is not on sale. */
export async function publishedVersion(tx: Db, key: string): Promise<number | undefined> {
  const [row] = await tx
    .select({ version: plans.version })
    .from(plans)
    .where(and(eq(plans.key, key), eq(plans.status, "published")))
    .limit(1);
  return row?.version;
}
