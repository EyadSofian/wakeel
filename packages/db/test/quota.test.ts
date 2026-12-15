import { newId, PLAN_CATALOG_V1, PlanLimits, quotaPeriod } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  assertWithinPlan,
  createDatabase,
  createWorkspace,
  type Database,
  effectiveLimits,
  effectiveModelTier,
  grantEntitlement,
  quotaStatus,
  reserveTurn,
  sql,
} from "../src/index";

const urls = inject("db");
let db: Database;

async function tenant(plan?: "starter" | "business" | "agency") {
  const id = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${id}, ${`${id}@example.test`}, 'Quota', true)`,
  );
  const { workspace } = await createWorkspace(db, { name: "Quota", slug: `q-${id.slice(-12)}`, ownerUserId: id });
  if (plan) {
    await db.withWorkspace(workspace.id, (tx) =>
      grantEntitlement(tx, { planKey: plan, planVersion: 1, reason: "quota test plan", grantedBy: id }),
    );
  }
  return { ws: workspace.id, user: id };
}

const addBot = (ws: string, n: number) =>
  db.withWorkspace(ws, async (tx) => {
    for (let i = 0; i < n; i++) {
      const id = newId("bot");
      await tx.execute(
        sql`insert into bots (id, workspace_id, name, slug) values (${id}, ${ws}, ${`Bot ${i}`}, ${`b-${id.slice(-10)}`})`,
      );
    }
  });

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 6 });
});

afterAll(async () => {
  await db?.close();
});

describe("plan catalogue (migration 0027)", () => {
  test("seeds exactly the published plans in PLAN_CATALOG_V1, with their prices", async () => {
    const rows = await db.platform.execute(
      sql`select p.key, p.status, p.limits, p.capabilities,
            (select amount_cents from plan_prices where plan_id = p.id and interval = 'monthly') as monthly,
            (select amount_cents from plan_prices where plan_id = p.id and interval = 'annual') as annual
          from plans p where p.version = 1 and p.key in ('starter', 'business', 'agency') order by p.sort_order`,
    );
    expect(rows.rows.map((r) => r["key"])).toEqual(["starter", "business", "agency"]);
    for (const plan of PLAN_CATALOG_V1) {
      const row = rows.rows.find((r) => r["key"] === plan.key);
      expect(row?.["status"]).toBe("published");
      expect(PlanLimits.parse(row?.["limits"])).toEqual(plan.limits);
      expect(row?.["capabilities"]).toEqual(plan.capabilities);
      expect(Number(row?.["monthly"])).toBe(plan.monthlyCents);
      expect(Number(row?.["annual"])).toBe(plan.annualCents);
    }
  });
});

describe("quotas", () => {
  test("a workspace on no catalogued plan is not enforced", async () => {
    const { ws } = await tenant();
    await addBot(ws, 8);
    const status = await db.withWorkspace(ws, (tx) => quotaStatus(tx, new Date()));
    expect(status).toMatchObject({ planKey: "free", enforced: false, limits: null });
    await expect(db.withWorkspace(ws, (tx) => assertWithinPlan(tx, "agents", 1, new Date()))).resolves.toBeUndefined();
  });

  test("model tiers follow the plan, and a workspace on no catalogued plan is not gated (ADR-088)", async () => {
    const { ws: free } = await tenant();
    expect(await db.withWorkspace(free, (tx) => effectiveModelTier(tx, new Date()))).toBeNull();
    for (const [plan, tier] of [
      ["starter", "standard"],
      ["business", "advanced"],
      ["agency", "premium"],
    ] as const) {
      const { ws } = await tenant(plan);
      expect(await db.withWorkspace(ws, (tx) => effectiveModelTier(tx, new Date())), plan).toBe(tier);
    }
  });

  test("Starter allows five agents and refuses the sixth, saying why", async () => {
    const { ws } = await tenant("starter");
    const limits = await db.withWorkspace(ws, (tx) => effectiveLimits(tx, new Date()));
    expect(limits).toMatchObject({ planKey: "starter", limits: { agents: 5 } });
    await addBot(ws, 5);
    await expect(db.withWorkspace(ws, (tx) => assertWithinPlan(tx, "agents", 1, new Date()))).rejects.toMatchObject({
      code: "plan_limit_reached",
      params: { limit: "5", resource: "agents" },
    });
  });

  test("Agency has no cap on agents but still caps storage", async () => {
    const { ws } = await tenant("agency");
    await addBot(ws, 30);
    await expect(db.withWorkspace(ws, (tx) => assertWithinPlan(tx, "agents", 1, new Date()))).resolves.toBeUndefined();
    await expect(
      db.withWorkspace(ws, (tx) => assertWithinPlan(tx, "storageBytes", 26 * 1024 ** 3, new Date())),
    ).rejects.toMatchObject({ code: "plan_limit_reached" });
  });

  test("a live message counts once however often its turn is retried", async () => {
    const { ws } = await tenant("starter");
    const now = new Date("2026-12-11T10:00:00Z");
    const first = await db.withWorkspace(ws, (tx) => reserveTurn(tx, "evt_one", now));
    const again = await db.withWorkspace(ws, (tx) => reserveTurn(tx, "evt_one", now));
    expect(first).toEqual({ allowed: true, used: 1 });
    expect(again).toEqual({ allowed: true, used: 1 });
    const status = await db.withWorkspace(ws, (tx) => quotaStatus(tx, now));
    expect(status.used.turnsPerMonth).toBe(1);
    // A new month starts from zero.
    const next = await db.withWorkspace(ws, (tx) => quotaStatus(tx, new Date("2027-01-02T00:00:00Z")));
    expect(next.used.turnsPerMonth).toBe(0);
  });

  test("turns stop at the allowance, and concurrent turns cannot both take the last one", async () => {
    const { ws } = await tenant("starter");
    // After the grant: entitlement is decided at `now`, and a grant only counts from when it was made.
    const now = new Date(Date.now() + 1000);
    const period = quotaPeriod(now);
    // Fill the month to one below the allowance directly, then race two new messages.
    await db.withWorkspace(ws, (tx) =>
      tx.execute(
        sql`insert into quota_turns (workspace_id, period, event_id)
            select ${ws}, ${period}, 'evt_' || g from generate_series(1, 9999) g`,
      ),
    );
    const [a, b] = await Promise.all([
      db.withWorkspace(ws, (tx) => reserveTurn(tx, "evt_race_a", now)),
      db.withWorkspace(ws, (tx) => reserveTurn(tx, "evt_race_b", now)),
    ]);
    expect([a.allowed, b.allowed].filter(Boolean)).toHaveLength(1);
    const status = await db.withWorkspace(ws, (tx) => quotaStatus(tx, now));
    expect(status.used.turnsPerMonth).toBe(10_000);
  });

  test("another workspace's turns are neither seen nor counted", async () => {
    const one = await tenant("starter");
    const two = await tenant("starter");
    const now = new Date("2026-12-11T10:00:00Z");
    await db.withWorkspace(one.ws, (tx) => reserveTurn(tx, "evt_shared_id", now));
    const seen = await db.withWorkspace(two.ws, (tx) => tx.execute(sql`select count(*)::int as n from quota_turns`));
    expect(seen.rows[0]?.["n"]).toBe(0);
    // The same event id in another workspace is its own message.
    expect(await db.withWorkspace(two.ws, (tx) => reserveTurn(tx, "evt_shared_id", now))).toEqual({
      allowed: true,
      used: 1,
    });
  });
});
