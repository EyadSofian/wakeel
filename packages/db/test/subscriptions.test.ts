import { AppError, type CreatePlanRequest, newId, type SubscriptionState, subscriptionPhase } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  activateTrial,
  cancelSubscription,
  changeSubscriptionPlan,
  createDatabase,
  createPlan,
  createPlanDraft,
  createSubscription,
  createWorkspace,
  currentSubscriptionFacts,
  type Database,
  effectiveLimits,
  extendSubscription,
  listPlatformUsers,
  listPlatformWorkspaces,
  listSubscriptions,
  loadEntitlement,
  platformOverview,
  publishPlan,
  quotaStatus,
  resumeSubscription,
  retirePlan,
  sql,
  subscriptionListSql,
  suspendSubscription,
  updatePlanDraft,
  workspaceBlock,
} from "../src/index";

/** Subscriptions without a payment provider, admission, and the Back Office's counts (ADR-098 §§4, 6). */

const urls = inject("db");
let db: Database;
let admin: string;
const DAY = 86_400_000;
const NOW = new Date();
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

const code = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof AppError ? e.code : String(e)),
  );

const planBody = (key: string, agents = 3): CreatePlanRequest => ({
  key,
  name: `Plan ${key}`,
  nameAr: null,
  description: "",
  descriptionAr: null,
  limits: { agents, workspaces: 1, members: 2, turnsPerMonth: 100, storageBytes: 1_000 },
  capabilities: { agency: false, templates: false, evaluations: false, whiteLabel: false, modelTier: "standard" },
  isPublic: false,
  sortOrder: 700,
  prices: { currency: "USD", monthly: { amountCents: 100, contactSales: false }, annual: null },
});

async function publishedPlan(agents = 3) {
  const key = `s_${newId("pln").slice(-10)}`;
  const draft = await createPlan(db.platform, planBody(key, agents), admin, NOW);
  await publishPlan(db.platform, draft.id, draft.revision, admin, NOW);
  return key;
}

async function workspace(members = 0) {
  const user = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${user}, ${`${user}@example.test`}, 'Sub', true)`,
  );
  const { workspace } = await createWorkspace(db, {
    name: `Sub ${user.slice(-6)}`,
    slug: `s-${user.slice(-12)}`,
    ownerUserId: user,
  });
  for (let i = 0; i < members; i++) {
    const other = newId("usr");
    await db.platform.execute(
      sql`insert into users (id, email, name, email_verified) values (${other}, ${`${other}@example.test`}, 'M', true)`,
    );
    await db.withWorkspace(workspace.id, (tx) =>
      tx.execute(
        sql`insert into memberships (id, workspace_id, user_id, role) values (${newId("mem")}, ${workspace.id}, ${other}, 'builder')`,
      ),
    );
  }
  return { ws: workspace.id, user };
}

async function subscribed(periodDays = 60) {
  const key = await publishedPlan();
  const { ws, user } = await workspace();
  const sub = await createSubscription(db.platform, {
    workspaceId: ws,
    planKey: key,
    interval: "monthly",
    periodEnd: at(periodDays),
    createdBy: admin,
    now: NOW,
  });
  return { key, ws, user, sub };
}

async function allRows(now: Date): Promise<Map<string, SubscriptionState>> {
  const out = new Map<string, SubscriptionState>();
  let after: string | undefined;
  for (;;) {
    const page = await listSubscriptions(db.platform, { limit: 100, ...(after ? { after } : {}) }, now);
    for (const r of page.rows) out.set(r.workspaceId, r.state);
    if (!page.hasMore) return out;
    after = page.rows.at(-1)?.workspaceId;
  }
}

const stateOf = async (ws: string, now = NOW) => (await allRows(now)).get(ws);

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

describe("creating", () => {
  test("puts the workspace on the plan's published version and updates the cached plan", async () => {
    const { key, ws, sub } = await subscribed();
    expect(sub).toMatchObject({ workspaceId: ws, planKey: key, planVersion: 1, status: "active", revision: 1 });
    const [row] = (await db.platform.execute(sql`select plan from workspaces where id = ${ws}`)).rows;
    expect(row?.["plan"]).toBe(key);
    const entitlement = await db.withWorkspace(ws, (tx) => loadEntitlement(tx, NOW));
    expect(entitlement).toMatchObject({ planKey: key, planVersion: 1, source: "subscription" });
  });

  test("one live subscription per workspace", async () => {
    const { key, ws } = await subscribed();
    const again = createSubscription(db.platform, {
      workspaceId: ws,
      planKey: key,
      interval: "annual",
      periodEnd: at(30),
      createdBy: admin,
      now: NOW,
    });
    expect(await code(again)).toBe("subscription_exists");
  });

  test("only a plan on sale, and only a future end within three years", async () => {
    const { ws } = await workspace();
    const base = { workspaceId: ws, interval: "monthly" as const, createdBy: admin, now: NOW };
    expect(await code(createSubscription(db.platform, { ...base, planKey: "standard", periodEnd: at(30) }))).toBe(
      "plan_not_on_sale",
    );
    const key = await publishedPlan();
    expect(await code(createSubscription(db.platform, { ...base, planKey: key, periodEnd: at(-1) }))).toBe(
      "validation_failed",
    );
    expect(await code(createSubscription(db.platform, { ...base, planKey: key, periodEnd: at(1200) }))).toBe(
      "validation_failed",
    );
  });
});

describe("changing", () => {
  test("a plan change takes the current version and keeps the period", async () => {
    const { ws, sub } = await subscribed();
    const next = await publishedPlan(9);
    const { before, after } = await changeSubscriptionPlan(db.platform, {
      id: sub.id,
      revision: sub.revision,
      planKey: next,
      now: NOW,
    });
    expect(before.planKey).toBe(sub.planKey);
    expect(after).toMatchObject({ planKey: next, planVersion: 1, revision: 2 });
    expect(after.currentPeriodEnd).toEqual(sub.currentPeriodEnd);
    expect((await db.withWorkspace(ws, (tx) => effectiveLimits(tx, NOW))).limits?.agents).toBe(9);
  });

  test("a stale revision is refused", async () => {
    const { sub } = await subscribed();
    await extendSubscription(db.platform, { id: sub.id, revision: sub.revision, days: 5, now: NOW });
    expect(await code(extendSubscription(db.platform, { id: sub.id, revision: sub.revision, days: 5, now: NOW }))).toBe(
      "revision_conflict",
    );
  });

  test("an ended period is extended from now, an open one from its end", async () => {
    const open = await subscribed(10);
    const extended = await extendSubscription(db.platform, { id: open.sub.id, revision: 1, days: 30, now: NOW });
    expect(extended.after.currentPeriodEnd.getTime()).toBe(open.sub.currentPeriodEnd.getTime() + 30 * DAY);

    const ended = await subscribed(10);
    const later = at(40);
    const revived = await extendSubscription(db.platform, { id: ended.sub.id, revision: 1, days: 30, now: later });
    expect(revived.after.currentPeriodEnd.getTime()).toBe(later.getTime() + 30 * DAY);
  });

  test("suspend, resume and cancel follow their states", async () => {
    const { ws, sub } = await subscribed();
    const reason = "Unpaid invoice INV-1";
    const suspended = await suspendSubscription(db.platform, { id: sub.id, revision: 1, by: admin, reason, now: NOW });
    expect(suspended.after).toMatchObject({ status: "suspended", suspendedReason: reason });
    expect(await code(suspendSubscription(db.platform, { id: sub.id, revision: 2, by: admin, reason, now: NOW }))).toBe(
      "subscription_state",
    );
    const resumed = await resumeSubscription(db.platform, { id: sub.id, revision: 2, now: NOW });
    expect(resumed.after).toMatchObject({ status: "active", suspendedAt: null, suspendedReason: null });

    await cancelSubscription(db.platform, {
      id: sub.id,
      revision: 3,
      by: admin,
      reason: "Customer left us.",
      now: NOW,
    });
    const [row] = (await db.platform.execute(sql`select plan from workspaces where id = ${ws}`)).rows;
    expect(row?.["plan"]).toBe("free");
    expect(await db.withWorkspace(ws, (tx) => currentSubscriptionFacts(tx))).toBeUndefined();
  });

  test("a retired version stays with its subscription", async () => {
    const { key, ws } = await subscribed();
    const draft = await createPlanDraft(db.platform, key, admin, NOW);
    const bigger = await updatePlanDraft(db.platform, draft.id, draft.revision, { ...planBody(key, 40) }, NOW);
    await publishPlan(db.platform, bigger.id, bigger.revision, admin, NOW);
    expect((await db.withWorkspace(ws, (tx) => effectiveLimits(tx, NOW))).limits?.agents).toBe(3);
  });
});

describe("admission (ADR-098 §4)", () => {
  test("a suspended workspace and a lapsed one are blocked, each with its own code", async () => {
    const live = await subscribed();
    expect(await db.withWorkspace(live.ws, (tx) => workspaceBlock(tx, NOW))).toBeUndefined();
    await suspendSubscription(db.platform, {
      id: live.sub.id,
      revision: 1,
      by: admin,
      reason: "Abuse report 42.",
      now: NOW,
    });
    expect(await db.withWorkspace(live.ws, (tx) => workspaceBlock(tx, NOW))).toBe("workspace_suspended");

    const ending = await subscribed(5);
    expect(await db.withWorkspace(ending.ws, (tx) => workspaceBlock(tx, at(10)))).toBeUndefined();
    expect(await db.withWorkspace(ending.ws, (tx) => workspaceBlock(tx, at(20)))).toBe("subscription_lapsed");
  });

  test("a workspace's transaction sees only its own subscription", async () => {
    const a = await subscribed();
    const b = await workspace();
    await suspendSubscription(db.platform, {
      id: a.sub.id,
      revision: 1,
      by: admin,
      reason: "Two-tenant check.",
      now: NOW,
    });
    expect(await db.withWorkspace(b.ws, (tx) => currentSubscriptionFacts(tx))).toBeUndefined();
    expect(await db.withWorkspace(b.ws, (tx) => workspaceBlock(tx, NOW))).toBeUndefined();
    expect((await db.withWorkspace(a.ws, (tx) => currentSubscriptionFacts(tx)))?.status).toBe("suspended");
  });
});

describe("the Studio's view of the subscription (quota standing)", () => {
  test("says suspended, grace and lapsed with the dates, and nothing without a subscription", async () => {
    const { ws, sub } = await subscribed(10);
    const standing = async (now: Date) => (await db.withWorkspace(ws, (tx) => quotaStatus(tx, now))).standing;
    expect(await standing(NOW)).toMatchObject({ phase: "expiring", periodEnd: sub.currentPeriodEnd });
    expect((await standing(at(12)))?.phase).toBe("grace");
    expect((await standing(at(12)))?.graceEndsAt.getTime()).toBe(sub.currentPeriodEnd.getTime() + 14 * DAY);
    expect((await standing(at(30)))?.phase).toBe("lapsed");
    await suspendSubscription(db.platform, {
      id: sub.id,
      revision: 1,
      by: admin,
      reason: "Shown in Studio.",
      now: NOW,
    });
    expect((await standing(NOW))?.phase).toBe("suspended");

    const bare = await workspace();
    expect((await db.withWorkspace(bare.ws, (tx) => quotaStatus(tx, NOW))).standing).toBeNull();
  });
});

describe("the list", () => {
  test("SQL and subscriptionPhase agree at every boundary", async () => {
    const { ws, sub } = await subscribed(30);
    const end = sub.currentPeriodEnd.getTime();
    for (const offset of [-20, -14.01, -13.99, -1, 1, 13.99, 14.01]) {
      // `now` relative to the period end, in days: negative is before it ends.
      const now = new Date(end + offset * DAY);
      const expected = subscriptionPhase({ ...sub, currentPeriodEnd: sub.currentPeriodEnd }, now);
      expect(await stateOf(ws, now), `offset ${offset}`).toBe(expected);
    }
  });

  test("trialing, none, suspended and cancelled, and the filters", async () => {
    const trialKey = await publishedPlan();
    const trialing = await workspace();
    await db.withWorkspace(trialing.ws, (tx) =>
      activateTrial(tx, { planKey: trialKey, createdBy: admin, subjects: [] }),
    );
    const bare = await workspace();
    const paused = await subscribed();
    await suspendSubscription(db.platform, {
      id: paused.sub.id,
      revision: 1,
      by: admin,
      reason: "Paused for review.",
      now: NOW,
    });
    const gone = await subscribed();
    await cancelSubscription(db.platform, {
      id: gone.sub.id,
      revision: 1,
      by: admin,
      reason: "Contract ended.",
      now: NOW,
    });

    const states = await allRows(NOW);
    expect(states.get(trialing.ws)).toBe("trialing");
    expect(states.get(bare.ws)).toBe("none");
    expect(states.get(paused.ws)).toBe("suspended");
    expect(states.get(gone.ws)).toBe("cancelled");

    const suspendedOnly = await listSubscriptions(db.platform, { state: "suspended", limit: 100 }, NOW);
    expect(suspendedOnly.rows.every((r) => r.state === "suspended")).toBe(true);
    const byPlan = await listSubscriptions(db.platform, { plan: trialKey }, NOW);
    expect(byPlan.rows.map((r) => r.workspaceId)).toEqual([trialing.ws]);
    expect(byPlan.rows[0]?.trial?.planKey).toBe(trialKey);
    expect(await stateOf(trialing.ws)).toBe("trialing");
  });
});

describe("Back Office counts read through the lookups (ADR-098 §6)", () => {
  test("member counts, workspace counts, trials and the overview are not hidden by RLS", async () => {
    const key = await publishedPlan();
    const { ws, user } = await workspace(2);
    await db.withWorkspace(ws, (tx) => activateTrial(tx, { planKey: key, createdBy: admin, subjects: [] }));

    const row = (await listPlatformWorkspaces(db.platform, { search: user.slice(-12) }, new Date())).workspaces.find(
      (w) => w.id === ws,
    );
    expect(row).toMatchObject({ memberCount: 3, trialStatus: "active" });

    const users = await listPlatformUsers(db.platform, { search: user });
    expect(users.users.find((u) => u.id === user)?.workspaceCount).toBe(1);
    expect((await platformOverview(db.platform)).activeTrials).toBeGreaterThan(0);
  });

  test("retiring the plan does not drop the subscription's state from the list", async () => {
    const { key, ws } = await subscribed();
    const [published] = (
      await db.platform.execute(sql`select id from plans where key = ${key} and status = 'published'`)
    ).rows as { id: string }[];
    await retirePlan(db.platform, published?.id ?? "", admin, "Retired in a list test.", NOW);
    expect(await stateOf(ws)).toBe("active");
  });
});

describe("the Subscriptions list search and paging (ADR-103 §6)", () => {
  const tag = newId("ws").slice(-10).toLowerCase();
  const insertWorkspace = (name: string, slug: string) =>
    db.platform.execute(
      sql`insert into workspaces (id, name, slug, plan) values (${newId("ws")}, ${name}, ${slug}, 'free')`,
    );

  test("a search term is matched as text: % and _ are not wildcards", async () => {
    await insertWorkspace(`${tag} 50%_off`, `s-${tag}-a`);
    await insertWorkspace(`${tag} 50xxoff`, `s-${tag}-b`);
    const found = await listSubscriptions(db.platform, { search: `${tag} 50%_off`, limit: 100 }, NOW);
    expect(found.rows.map((r) => r.workspaceName)).toEqual([`${tag} 50%_off`]);

    const underscore = await listSubscriptions(db.platform, { search: "_", limit: 100 }, NOW);
    expect(underscore.rows.every((r) => `${r.workspaceName}${r.workspaceSlug}`.includes("_"))).toBe(true);
    await expect(listSubscriptions(db.platform, { search: "100\\" }, NOW)).resolves.toBeDefined();
  });

  test("an Arabic name is found by an Arabic term", async () => {
    await insertWorkspace(`عيادة النور ${tag}`, `s-${tag}-ar`);
    const found = await listSubscriptions(db.platform, { search: `عيادة النور ${tag}` }, NOW);
    expect(found.rows.map((r) => r.workspaceSlug)).toEqual([`s-${tag}-ar`]);
  });

  test("a filtered list pages without skipping or repeating a row", async () => {
    const ids = new Set<string>();
    let after: string | undefined;
    for (;;) {
      const page = await listSubscriptions(db.platform, { state: "none", limit: 7, ...(after ? { after } : {}) }, NOW);
      for (const r of page.rows) {
        expect(r.state).toBe("none");
        expect(ids.has(r.workspaceId)).toBe(false);
        ids.add(r.workspaceId);
      }
      if (!page.hasMore) break;
      after = page.rows.at(-1)?.workspaceId;
    }
    const all = await allRows(NOW);
    expect(ids.size).toBe([...all.values()].filter((s) => s === "none").length);
  });

  describe("a page reads about a page of workspaces, not all of them", () => {
    interface PlanNode {
      "Relation Name"?: string;
      "Index Name"?: string;
      "Node Type": string;
      "Actual Rows": number;
      "Actual Loops": number;
      Plans?: PlanNode[];
    }
    const walk = (n: PlanNode, out: PlanNode[] = []): PlanNode[] => {
      out.push(n);
      for (const c of n.Plans ?? []) walk(c, out);
      return out;
    };

    async function explain(query: Parameters<typeof subscriptionListSql>[0]) {
      const rows = (
        await db.platform.execute(sql`explain (analyze, format json) ${subscriptionListSql(query, NOW, 25)}`)
      ).rows as { "QUERY PLAN": { Plan: PlanNode }[] }[];
      const root = rows[0]?.["QUERY PLAN"][0]?.Plan as PlanNode;
      const nodes = walk(root);
      const workspaceRows = nodes
        .filter((n) => n["Relation Name"] === "workspaces")
        .reduce((sum, n) => sum + n["Actual Rows"] * n["Actual Loops"], 0);
      const lateralLoops = nodes
        // The newest-subscription lookup is the scan of subscriptions_owner_idx, once per workspace.
        .filter((n) => n["Index Name"] === "subscriptions_owner_idx")
        .reduce((max, n) => Math.max(max, n["Actual Loops"]), 0);
      return { workspaceRows, lateralLoops };
    }

    beforeAll(async () => {
      await db.platform.execute(sql`
        insert into workspaces (id, name, slug, plan)
        select 'ws_' || substr(md5(${tag} || g::text), 1, 26), 'Bulk workspace ' || g, 'bulk-' || ${tag} || '-' || g, 'free'
        from generate_series(1, 2000) g`);
      await db.platform.execute(sql`analyze workspaces`);
      await db.platform.execute(sql`analyze subscriptions`);
    });

    test("the first page", async () => {
      const plan = await explain({});
      expect(plan.workspaceRows).toBeLessThanOrEqual(26);
      expect(plan.lateralLoops).toBeLessThanOrEqual(26);
    });

    test("a page after a cursor", async () => {
      const [mid] = (await db.platform.execute(sql`select id from workspaces order by id offset 1000 limit 1`))
        .rows as { id: string }[];
      const plan = await explain({ after: mid?.id ?? "" });
      expect(plan.workspaceRows).toBeLessThanOrEqual(26);
      expect(plan.lateralLoops).toBeLessThanOrEqual(26);
    });

    test("a state filter looks up only the workspaces that can be in that state", async () => {
      const [{ n } = { n: 0 }] = (
        await db.platform.execute(sql`select count(*)::int as n from subscriptions where status = 'suspended'`)
      ).rows as { n: number }[];
      const plan = await explain({ state: "suspended" });
      expect(plan.lateralLoops).toBeLessThanOrEqual(n);
      expect(plan.workspaceRows).toBeLessThanOrEqual(n);
    });

    test("a plan filter with no holder looks nothing up", async () => {
      const plan = await explain({ plan: "no_such_plan" });
      expect(plan.lateralLoops).toBe(0);
    });
  });
});
