import { AppError, type CreatePlanRequest, newId } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  activateTrial,
  catalogPlan,
  createDatabase,
  createPlan,
  createPlanDraft,
  createWorkspace,
  type Database,
  deletePlanDraft,
  effectiveLimits,
  effectiveModelTier,
  getPlanVersion,
  grantEntitlement,
  listPlanFamilies,
  listPublicPlans,
  planHistory,
  publishPlan,
  retirePlan,
  sql,
  updatePlanDraft,
} from "../src/index";
import { databaseNow } from "../src/testing/index";

/**
 * The plan lifecycle (ADR-098 §1) against real Postgres. Every test uses its own plan key, so the
 * seeded Starter, Business and Agency rows other suites rely on are never touched.
 */

const urls = inject("db");
let db: Database;
let admin: string;
const now = () => new Date();

const uniqueKey = () => `t_${newId("pln").slice(-10)}`;

const body = (key: string, overrides: Partial<CreatePlanRequest> = {}): CreatePlanRequest => ({
  key,
  name: "Test plan",
  nameAr: "خطة تجريبية",
  description: "For the lifecycle tests.",
  descriptionAr: null,
  limits: { agents: 3, workspaces: 1, members: 2, turnsPerMonth: 1_000, storageBytes: 1_000_000 },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: true,
  sortOrder: 500,
  prices: {
    currency: "USD",
    monthly: { amountCents: 9_900, contactSales: false },
    annual: { amountCents: 99_000, contactSales: false },
  },
  ...overrides,
});

const code = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof AppError ? e.code : String(e)),
  );

async function published(key: string, overrides: Partial<CreatePlanRequest> = {}) {
  const draft = await createPlan(db.platform, body(key, overrides), admin, now());
  return (await publishPlan(db.platform, draft.id, draft.revision, admin, now())).published;
}

async function workspace() {
  const user = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${user}, ${`${user}@example.test`}, 'Plans', true)`,
  );
  const { workspace } = await createWorkspace(db, { name: "Plans", slug: `p-${user.slice(-12)}`, ownerUserId: user });
  return { ws: workspace.id, user };
}

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 6 });
  admin = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${admin}, ${`${admin}@example.test`}, 'Admin', true)`,
  );
});

afterAll(async () => {
  await db?.close();
});

describe("drafts", () => {
  test("a new key starts as version 1 in draft, with its prices", async () => {
    const key = uniqueKey();
    const plan = await createPlan(db.platform, body(key), admin, now());
    expect(plan).toMatchObject({ key, version: 1, status: "draft", revision: 1, nameAr: "خطة تجريبية" });
    expect(plan.prices).toEqual({
      currency: "USD",
      monthly: { amountCents: 9_900, contactSales: false },
      annual: { amountCents: 99_000, contactSales: false },
    });
  });

  test("a key cannot be created twice", async () => {
    const key = uniqueKey();
    await createPlan(db.platform, body(key), admin, now());
    expect(await code(createPlan(db.platform, body(key), admin, now()))).toBe("plan_key_taken");
  });

  test("an edit names the revision it started from, and a stale one is refused", async () => {
    const plan = await createPlan(db.platform, body(uniqueKey()), admin, now());
    const edited = await updatePlanDraft(
      db.platform,
      plan.id,
      plan.revision,
      { ...body(plan.key), name: "Renamed", prices: { ...body(plan.key).prices, annual: null } },
      now(),
    );
    expect(edited).toMatchObject({ name: "Renamed", revision: 2 });
    expect(edited.prices?.annual).toBeNull();

    expect(await code(updatePlanDraft(db.platform, plan.id, plan.revision, body(plan.key), now()))).toBe(
      "revision_conflict",
    );
  });

  test("contact sales stores no amount", async () => {
    const plan = await createPlan(
      db.platform,
      body(uniqueKey(), {
        prices: { currency: "USD", monthly: { amountCents: null, contactSales: true }, annual: null },
      }),
      admin,
      now(),
    );
    expect(plan.prices?.monthly).toEqual({ amountCents: null, contactSales: true });
  });

  test("a draft can be deleted; nothing else can", async () => {
    const draft = await createPlan(db.platform, body(uniqueKey()), admin, now());
    await deletePlanDraft(db.platform, draft.id, draft.revision);
    expect(await code(getPlanVersion(db.platform, draft.id))).toBe("plan_not_found");

    const live = await published(uniqueKey());
    expect(await code(deletePlanDraft(db.platform, live.id, live.revision))).toBe("plan_not_editable");
  });
});

describe("publishing", () => {
  test("a published version cannot be edited", async () => {
    const live = await published(uniqueKey());
    expect(await code(updatePlanDraft(db.platform, live.id, live.revision, body(live.key), now()))).toBe(
      "plan_not_editable",
    );
  });

  test("the next version is a draft copied from the newest, and only one draft may exist", async () => {
    const live = await published(uniqueKey());
    const next = await createPlanDraft(db.platform, live.key, admin, now());
    expect(next).toMatchObject({ key: live.key, version: 2, status: "draft", name: live.name, limits: live.limits });
    expect(next.prices).toEqual(live.prices);
    expect(await code(createPlanDraft(db.platform, live.key, admin, now()))).toBe("plan_draft_exists");
  });

  test("two administrators starting a version at once get one draft", async () => {
    const live = await published(uniqueKey());
    const results = await Promise.all([1, 2, 3].map(() => code(createPlanDraft(db.platform, live.key, admin, now()))));
    expect(results.filter((r) => r === "resolved")).toHaveLength(1);
    expect(results.filter((r) => r === "plan_draft_exists")).toHaveLength(2);
  });

  test("publishing retires the version it replaces, so one version of a key is on sale", async () => {
    const v1 = await published(uniqueKey());
    const draft = await createPlanDraft(db.platform, v1.key, admin, now());
    const { published: v2, superseded } = await publishPlan(db.platform, draft.id, draft.revision, admin, now());
    expect(v2).toMatchObject({ version: 2, status: "published", publishedBy: admin });
    expect(superseded).toMatchObject({ id: v1.id, status: "retired", retiredReason: null });

    const history = await planHistory(db.platform, v1.key);
    expect(history.map((h) => [h.version, h.status])).toEqual([
      [2, "published"],
      [1, "retired"],
    ]);
    const family = (await listPlanFamilies(db.platform)).find((f) => f.key === v1.key);
    expect(family).toMatchObject({ versionCount: 2, draft: null, published: { version: 2 } });
  });

  test("publishing a stale revision is refused", async () => {
    const draft = await createPlan(db.platform, body(uniqueKey()), admin, now());
    await updatePlanDraft(db.platform, draft.id, draft.revision, body(draft.key), now());
    expect(await code(publishPlan(db.platform, draft.id, draft.revision, admin, now()))).toBe("revision_conflict");
  });

  test("retiring takes a key off sale with its reason; only the published version can be retired", async () => {
    const live = await published(uniqueKey());
    const retired = await retirePlan(db.platform, live.id, admin, "No longer sold to anyone.", now());
    expect(retired).toMatchObject({ status: "retired", retiredReason: "No longer sold to anyone." });
    expect(await code(retirePlan(db.platform, live.id, admin, "Twice is not allowed.", now()))).toBe(
      "plan_not_published",
    );
  });
});

describe("the public list", () => {
  test("shows published, public plans only", async () => {
    const shown = await published(uniqueKey());
    const hidden = await published(uniqueKey(), { isPublic: false });
    const draft = await createPlan(db.platform, body(uniqueKey()), admin, now());
    const retired = await published(uniqueKey());
    await retirePlan(db.platform, retired.id, admin, "Gone from the price list.", now());

    const keys = (await listPublicPlans(db.platform)).map((p) => p.key);
    expect(keys).toContain(shown.key);
    for (const k of [hidden.key, draft.key, retired.key]) expect(keys).not.toContain(k);
  });

  test("is in sort order and carries no lifecycle metadata", async () => {
    const plans = await listPublicPlans(db.platform);
    const orders = plans.map((p) => p.key);
    expect(orders.slice(0, 3)).toEqual(["starter", "business", "agency"]);
    for (const p of plans) {
      expect(Object.keys(p).sort()).toEqual(
        ["capabilities", "description", "descriptionAr", "key", "limits", "name", "nameAr", "prices", "version"].sort(),
      );
    }
  });
});

describe("customers keep the version they are on (ADR-098 §1)", () => {
  test("a grant on version 1 keeps version 1's limits after version 2 is published", async () => {
    const v1 = await published(uniqueKey(), { capabilities: { ...body("x").capabilities, modelTier: "standard" } });
    const { ws, user } = await workspace();
    await db.withWorkspace(ws, (tx) =>
      grantEntitlement(tx, { planKey: v1.key, planVersion: 1, reason: "version pin test", grantedBy: user }),
    );

    const draft = await createPlanDraft(db.platform, v1.key, admin, now());
    const bigger = {
      ...body(v1.key),
      limits: { ...v1.limits, agents: 50 },
      capabilities: { ...v1.capabilities, modelTier: "premium" as const },
    };
    const edited = await updatePlanDraft(db.platform, draft.id, draft.revision, bigger, now());
    await publishPlan(db.platform, edited.id, edited.revision, admin, now());

    // The grant was stamped by the database's clock, so the database's clock says whether it is live.
    const at = await databaseNow(urls);
    const limits = await db.withWorkspace(ws, (tx) => effectiveLimits(tx, at));
    expect(limits.limits?.agents).toBe(3);
    expect(await db.withWorkspace(ws, (tx) => effectiveModelTier(tx, at))).toBe("standard");
  });

  test("retiring a key does not leave its customers without limits", async () => {
    const live = await published(uniqueKey());
    const { ws, user } = await workspace();
    await db.withWorkspace(ws, (tx) =>
      grantEntitlement(tx, { planKey: live.key, planVersion: 1, reason: "retire pin test", grantedBy: user }),
    );
    await retirePlan(db.platform, live.id, admin, "Taken off sale in a test.", now());

    const at = await databaseNow(urls);
    const limits = await db.withWorkspace(ws, (tx) => effectiveLimits(tx, at));
    expect(limits).toMatchObject({ planKey: live.key, limits: { agents: 3 } });
  });

  test("a trial records the version on sale when it starts", async () => {
    const live = await published(uniqueKey());
    const { ws, user } = await workspace();
    const trial = await db.withWorkspace(ws, (tx) =>
      activateTrial(tx, { planKey: live.key, createdBy: user, subjects: [] }),
    );
    expect(trial.planVersion).toBe(1);
  });

  test("without a version, the published row applies, else the newest that was on sale, never a draft", async () => {
    const live = await published(uniqueKey());
    await createPlanDraft(db.platform, live.key, admin, now());
    expect((await catalogPlan(db.platform, live.key, undefined))?.limits.agents).toBe(3);

    await retirePlan(db.platform, live.id, admin, "Retired for the fallback test.", now());
    expect((await catalogPlan(db.platform, live.key, undefined))?.limits.agents).toBe(3);

    const onlyDraft = await createPlan(db.platform, body(uniqueKey()), admin, now());
    expect(await catalogPlan(db.platform, onlyDraft.key, undefined)).toBeUndefined();
    expect(await catalogPlan(db.platform, onlyDraft.key, 1)).toBeUndefined();
  });
});
