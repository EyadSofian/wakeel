import { randomBytes } from "node:crypto";
import { Subscription, SubscriptionList } from "@wakeel/contracts";
import { grantAdmin, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * Subscriptions over HTTP (ADR-098 §4): who may change them, that every change is audited against
 * the workspace, the plan picker's server-side rules, and that a suspended workspace's messages are
 * refused with a code before any turn is queued.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({ bridge: true });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `s-${randomBytes(4).toString("hex")}`;

async function adminWith(roleKey: string): Promise<Browser> {
  const browser = await signUp(stack.app);
  await stack.db.platform.execute(
    sql`update users set email_verified = true, two_factor_enabled = true where id = ${browser.userId}`,
  );
  await grantAdmin(stack.db.platform, { userId: browser.userId, roleKey, grantedBy: browser.userId });
  return browser;
}

async function customerWorkspace() {
  const owner = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${owner.userId}`);
  const res = await owner.send("POST", "/v1/workspaces", { name: "Customer", slug: slug() });
  expect(res.statusCode, res.body).toBe(201);
  return { owner, ws: res.json().id as string };
}

const withRevision = (browser: Browser, url: string, revision: number, body: unknown) =>
  stack.app.inject({
    method: "POST",
    url,
    headers: { cookie: browser.cookie, origin: STUDIO, "x-csrf-token": browser.csrf, "if-match": `"${revision}"` },
    payload: body as object,
  });

const inAMonth = () => new Date(Date.now() + 30 * 86_400_000).toISOString();

describe("who may manage subscriptions", () => {
  test("a customer, support and read-only cannot change one; read-only can list", async () => {
    const { owner, ws } = await customerWorkspace();
    const body = { planKey: "starter", interval: "monthly", periodEnd: inAMonth(), reason: "I want a plan." };
    expect((await owner.send("POST", `/v1/admin/workspaces/${ws}/subscription`, body)).statusCode).toBe(403);
    expect((await owner.get("/v1/admin/subscriptions")).statusCode).toBe(403);

    const support = await adminWith("support");
    expect((await support.send("POST", `/v1/admin/workspaces/${ws}/subscription`, body)).statusCode).toBe(403);

    const reader = await adminWith("readonly");
    expect((await reader.get("/v1/admin/subscriptions")).statusCode).toBe(200);
    expect((await reader.send("POST", `/v1/admin/workspaces/${ws}/subscription`, body)).statusCode).toBe(403);
  });
});

describe("the lifecycle", () => {
  test("billing creates, changes, extends, suspends, resumes and cancels, each audited on the workspace", async () => {
    const billing = await adminWith("billing");
    const { ws } = await customerWorkspace();

    const created = await billing.send("POST", `/v1/admin/workspaces/${ws}/subscription`, {
      planKey: "starter",
      interval: "monthly",
      periodEnd: inAMonth(),
      reason: "Signed order form 118.",
    });
    expect(created.statusCode, created.body).toBe(201);
    let sub = Subscription.parse(created.json());
    expect(sub).toMatchObject({ planKey: "starter", status: "active" });

    const base = `/v1/admin/subscriptions/${sub.id}`;
    const steps: [string, unknown, Partial<Subscription>][] = [
      ["plan", { planKey: "business", reason: "Upgraded on the call." }, { planKey: "business" }],
      ["extend", { days: 30, reason: "Goodwill month." }, {}],
      ["suspend", { reason: "Unpaid invoice 118." }, { status: "suspended" }],
      ["resume", { reason: "Invoice 118 paid." }, { status: "active" }],
      ["cancel", { reason: "Customer closed the account." }, { status: "cancelled" }],
    ];
    for (const [action, body, expected] of steps) {
      const res = await withRevision(billing, `${base}/${action}`, sub.revision, body);
      expect(res.statusCode, `${action}: ${res.body}`).toBe(200);
      sub = Subscription.parse(res.json());
      expect(sub).toMatchObject(expected);
    }

    const audit = await stack.db.platform.execute(
      sql`select action, permission, target_workspace_id from admin_audit_log
          where actor_user_id = ${billing.userId} order by created_at`,
    );
    expect(audit.rows.map((r) => r["action"])).toEqual([
      "subscription.create",
      "subscription.change_plan",
      "subscription.extend",
      "subscription.suspend",
      "subscription.resume",
      "subscription.cancel",
    ]);
    expect(audit.rows.every((r) => r["permission"] === "subscriptions.write" && r["target_workspace_id"] === ws)).toBe(
      true,
    );
  });

  test("a stale revision, a missing reason and a plan not on sale are refused", async () => {
    const billing = await adminWith("billing");
    const { ws } = await customerWorkspace();
    const notOnSale = await billing.send("POST", `/v1/admin/workspaces/${ws}/subscription`, {
      planKey: "standard",
      interval: "monthly",
      periodEnd: inAMonth(),
      reason: "The old default.",
    });
    expect(notOnSale.json().code).toBe("plan_not_on_sale");

    const sub = Subscription.parse(
      (
        await billing.send("POST", `/v1/admin/workspaces/${ws}/subscription`, {
          planKey: "starter",
          interval: "annual",
          periodEnd: inAMonth(),
          reason: "Annual deal.",
        })
      ).json(),
    );
    const noReason = await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/suspend`, 1, { reason: "no" });
    expect(noReason.statusCode).toBe(400);
    await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/extend`, 1, { days: 1, reason: "One more day." });
    const stale = await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/extend`, 1, {
      days: 1,
      reason: "One more day.",
    });
    expect(stale.json().code).toBe("revision_conflict");
  });

  test("the list filters by state and plan", async () => {
    const billing = await adminWith("billing");
    const { ws } = await customerWorkspace();
    const sub = Subscription.parse(
      (
        await billing.send("POST", `/v1/admin/workspaces/${ws}/subscription`, {
          planKey: "agency",
          interval: "monthly",
          periodEnd: inAMonth(),
          reason: "Agency pilot.",
        })
      ).json(),
    );
    await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/suspend`, 1, { reason: "Paused for review." });
    const list = SubscriptionList.parse(
      (await billing.get("/v1/admin/subscriptions?state=suspended&limit=100")).json(),
    );
    expect(list.rows.find((r) => r.workspaceId === ws)).toMatchObject({ state: "suspended" });
    expect(list.rows.every((r) => r.state === "suspended")).toBe(true);
    const bad = await billing.get("/v1/admin/subscriptions?state=paused");
    expect(bad.statusCode).toBe(400);
  });
});

describe("the plan picker's rules on the server", () => {
  test("a trial and a grant need a real plan", async () => {
    const superadmin = await adminWith("superadmin");
    const { ws } = await customerWorkspace();
    const trial = await superadmin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "standard" });
    expect(trial.json().code).toBe("plan_not_on_sale");
    const grant = await superadmin.send("POST", `/v1/admin/workspaces/${ws}/grants`, {
      planKey: "business",
      planVersion: 99,
      reason: "A version that never existed.",
    });
    expect(grant.json().code).toBe("plan_not_found");
  });
});

describe("suspension is enforced (ADR-098 §4)", () => {
  test("a suspended workspace's messages are refused with the code and a fix, and nothing is queued", async () => {
    const billing = await adminWith("billing");
    const { owner, ws } = await customerWorkspace();
    const bot = await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "Desk", slug: slug() });
    expect(bot.statusCode, bot.body).toBe(201);
    const emulator = `/v1/workspaces/${ws}/bots/${bot.json().id}/emulator/conversations/emu-${randomBytes(4).toString("hex")}/messages`;
    const hello = { userId: "test-user", message: { type: "text", text: "مرحبا" } };

    const sub = Subscription.parse(
      (
        await billing.send("POST", `/v1/admin/workspaces/${ws}/subscription`, {
          planKey: "business",
          interval: "monthly",
          periodEnd: inAMonth(),
          reason: "Business contract.",
        })
      ).json(),
    );
    await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/suspend`, 1, { reason: "Abuse report 9." });

    const jobs = stack.jobs.length;
    const refused = await owner.send("POST", emulator, hello);
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.json()).toMatchObject({ code: "workspace_suspended", title: "This workspace is suspended" });
    expect(refused.json().fix).toMatch(/kept/);
    expect(stack.jobs.length).toBe(jobs);

    await withRevision(billing, `/v1/admin/subscriptions/${sub.id}/resume`, 2, { reason: "Report resolved." });
    expect((await owner.send("POST", emulator, hello)).statusCode).toBe(202);
  });
});

describe("the Back Office lists see through RLS (ADR-098 §6)", () => {
  test("a workspace's member count and a user's workspace count are real", async () => {
    const reader = await adminWith("readonly");
    const { owner } = await customerWorkspace();
    const users = (await reader.get(`/v1/admin/users?search=${encodeURIComponent(owner.email)}`)).json();
    expect(users.users[0]).toMatchObject({ id: owner.userId, workspaceCount: 1 });
  });
});
