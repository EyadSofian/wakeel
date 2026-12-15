import { grantAdmin, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { adminWith } from "./admin-helpers";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * `/v1/admin/*` over HTTP (ADR-078).
 *
 * The point of this suite is the boundary, not the logic: the logic has unit tests in
 * `@wakeel/contracts` and database tests in `@wakeel/db`. What is checked here is that no request
 * can talk its way past the guard — not by sending a role, not by visiting the URL, not with an
 * API key, and not for another tenant's workspace.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

/** Makes this browser's user an administrator with a built-in role, and enrols two-factor. */
async function makeAdmin(browser: Browser, roleKey: string, { twoFactor = true } = {}) {
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${browser.userId}`);
  if (twoFactor) {
    await stack.db.platform.execute(sql`update users set two_factor_enabled = true where id = ${browser.userId}`);
  }
  await grantAdmin(stack.db.platform, {
    userId: browser.userId,
    roleKey,
    grantedBy: browser.userId,
  });
}

/** A workspace owned by this browser's user. */
async function workspaceFor(browser: Browser, slug: string): Promise<string> {
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${browser.userId}`);
  const res = await browser.send("POST", "/v1/workspaces", { name: `WS ${slug}`, slug });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as string;
}

describe("a customer cannot reach the Back Office", () => {
  test("every administrative route answers 403 to a signed-in customer", async () => {
    const customer = await signUp(stack.app);
    for (const url of [
      "/v1/admin/me",
      "/v1/admin/overview",
      "/v1/admin/overview/activity",
      "/v1/admin/users",
      "/v1/admin/workspaces",
      "/v1/admin/admins",
      "/v1/admin/audit",
    ]) {
      const res = await customer.get(url);
      expect(res.statusCode, `${url}: ${res.body}`).toBe(403);
      expect(res.json().code).toBe("admin_forbidden");
    }
  });

  /*
   * The brief's hard requirement, as a request: administrative access must not be obtainable by
   * changing a client-side role. There is no field to change, so the closest a client can come is
   * asserting one — and it is ignored, because the guard reads only stored rows.
   */
  test("asserting a role in the body or a header changes nothing", async () => {
    const customer = await signUp(stack.app);
    const forged = await stack.app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: {
        cookie: customer.cookie,
        "x-admin-role": "superadmin",
        "x-wakeel-admin": "true",
        "x-role": "superadmin",
      },
    });
    expect(forged.statusCode).toBe(403);

    const posted = await customer.send("POST", "/v1/admin/admins", {
      userId: customer.userId,
      roleKey: "superadmin",
    });
    expect(posted.statusCode).toBe(403);
    expect(posted.json().code).toBe("admin_forbidden");
  });

  test("a customer cannot grant themselves a trial or an entitlement", async () => {
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `self-${Date.now().toString(36)}`);

    const trial = await customer.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });
    expect(trial.statusCode).toBe(403);

    const grant = await customer.send("POST", `/v1/admin/workspaces/${ws}/grants`, {
      planKey: "agency",
      planVersion: 1,
      reason: "I would like this please.",
    });
    expect(grant.statusCode).toBe(403);
  });

  test("an unauthenticated request is refused before anything else", async () => {
    const res = await stack.app.inject({ method: "GET", url: "/v1/admin/overview" });
    expect(res.statusCode).toBe(401);
  });
});

describe("two-factor is required", () => {
  test("an administrator who has not enrolled is told to, and can do nothing", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin", { twoFactor: false });

    const res = await admin.get("/v1/admin/overview");
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("admin_mfa_required");
  });

  test("enrolling opens the Back Office", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin", { twoFactor: false });
    expect((await admin.get("/v1/admin/overview")).json().code).toBe("admin_mfa_required");

    await stack.db.platform.execute(sql`update users set two_factor_enabled = true where id = ${admin.userId}`);
    const res = await admin.get("/v1/admin/overview");
    expect(res.statusCode, res.body).toBe(200);
    expect(typeof res.json().users).toBe("number");
  });
});

describe("the overview's activity (ADR-092)", () => {
  /*
   * Counts per day and workspaces per plan: platform tables only, never a tenant's content. The
   * sign-up and workspace made below must show up in today's figures.
   */
  test("counts today's sign-ups and workspace, and the workspaces per plan", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "readonly");
    const before = (await admin.get("/v1/admin/overview/activity")).json() as {
      signups: number[];
      workspaces: number[];
      plans: { planKey: string; workspaces: number }[];
    };
    const customer = await signUp(stack.app);
    await workspaceFor(customer, `act-${Date.now().toString(36)}`);

    const res = await admin.get("/v1/admin/overview/activity");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = res.json() as typeof before & { days: string[] };
    expect(body.days).toHaveLength(14);
    expect(body.signups).toHaveLength(14);
    expect(body.workspaces).toHaveLength(14);
    expect(body.days.at(-1)).toBe(new Date().toISOString().slice(0, 10));
    expect(body.signups.at(-1)).toBe((before.signups.at(-1) ?? 0) + 1);
    expect(body.workspaces.at(-1)).toBe((before.workspaces.at(-1) ?? 0) + 1);
    const total = (b: typeof before) => b.plans.reduce((n, p) => n + p.workspaces, 0);
    expect(total(body)).toBe(total(before) + 1);
    // Counts and plan keys only: no names, ids or content from inside a workspace.
    expect(Object.keys(body).sort()).toEqual(["days", "plans", "signups", "workspaces"]);
    expect(Object.keys(body.plans[0] ?? {}).sort()).toEqual(["planKey", "workspaces"]);
  });

  test("a reader gets it, and reading is not written to the audit log", async () => {
    const reader = await signUp(stack.app);
    await makeAdmin(reader, "readonly");
    expect((await reader.get("/v1/admin/overview/activity")).statusCode).toBe(200);
    const audit = await stack.db.platform.execute(
      sql`select count(*)::int as n from admin_audit_log where actor_user_id = ${reader.userId}`,
    );
    expect((audit.rows[0] as { n: number }).n).toBe(0);
  });
});

describe("permissions are per role", () => {
  test("support may extend a trial but may not grant a plan or an administrator", async () => {
    const support = await signUp(stack.app);
    await makeAdmin(support, "support");

    const me = await support.get("/v1/admin/me");
    expect(me.statusCode, me.body).toBe(200);
    expect(me.json().roleKey).toBe("support");
    expect(me.json().permissions).toContain("trials.extend");
    expect(me.json().permissions).not.toContain("plans.publish");

    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `sup-${Date.now().toString(36)}`);

    // Allowed by role, but there is no trial yet, so this is a 404 rather than a 403 — which is
    // the distinction that proves the permission passed.
    const extend = await support.send("POST", `/v1/admin/workspaces/${ws}/trial/extend`, { hours: 24 });
    expect(extend.statusCode).toBe(404);

    const grant = await support.send("POST", `/v1/admin/workspaces/${ws}/grants`, {
      planKey: "agency",
      planVersion: 1,
      reason: "Support should not be able to do this.",
    });
    expect(grant.statusCode).toBe(403);

    const newAdmin = await support.send("POST", "/v1/admin/admins", {
      userId: customer.userId,
      roleKey: "support",
    });
    expect(newAdmin.statusCode).toBe(403);
  });

  test("a read-only administrator cannot mutate anything", async () => {
    const reader = await signUp(stack.app);
    await makeAdmin(reader, "readonly");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `ro-${Date.now().toString(36)}`);

    expect((await reader.get("/v1/admin/workspaces")).statusCode).toBe(200);
    expect((await reader.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" })).statusCode).toBe(
      403,
    );
    expect((await reader.send("POST", `/v1/admin/workspaces/${ws}/trial/extend`, { hours: 1 })).statusCode).toBe(403);
  });
});

describe("an API key is not an administrator", () => {
  test("a bearer token is refused on an administrative route", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const res = await stack.app.inject({
      method: "GET",
      url: "/v1/admin/overview",
      headers: { cookie: admin.cookie, authorization: "Bearer wk_live_whatever" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("admin_forbidden");
  });
});

describe("the trial lifecycle over HTTP", () => {
  test("activate, extend, terminate — each audited, and the workspace survives", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `trl-${Date.now().toString(36)}`);

    const activated = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });
    expect(activated.statusCode, activated.body).toBe(201);
    const endsAt = new Date(activated.json().endsAt as string);
    const startedAt = new Date(activated.json().startedAt as string);
    expect(Math.round((endsAt.getTime() - startedAt.getTime()) / 3600_000)).toBe(48);

    const state = await admin.get(`/v1/admin/workspaces/${ws}`);
    expect(state.statusCode, state.body).toBe(200);
    expect(state.json().entitlement.planKey).toBe("business");
    expect(state.json().entitlement.source).toBe("trial");

    const extended = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial/extend`, { hours: 24 });
    expect(extended.statusCode, extended.body).toBe(200);
    expect(new Date(extended.json().endsAt as string).getTime()).toBe(endsAt.getTime() + 24 * 3600_000);

    const terminated = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial/terminate`, {
      reason: "Customer asked us to stop the trial.",
    });
    expect(terminated.statusCode, terminated.body).toBe(200);

    const after = await admin.get(`/v1/admin/workspaces/${ws}`);
    expect(after.json().entitlement.planKey).toBe("free");

    // The customer still has their workspace: expiry restricts capability and deletes nothing.
    const mine = await customer.get("/v1/workspaces");
    expect(mine.statusCode, mine.body).toBe(200);
    expect(JSON.stringify(mine.json())).toContain(ws);

    const audit = await admin.get("/v1/admin/audit");
    const actions = (audit.json().entries as { action: string; permission: string }[]).map((e) => e.action);
    expect(actions).toContain("trial.activate");
    expect(actions).toContain("trial.extend");
    expect(actions).toContain("trial.terminate");
  });

  test("a second trial for the same workspace is refused", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `dup-${Date.now().toString(36)}`);

    expect((await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" })).statusCode).toBe(
      201,
    );
    const again = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe("trial_already_active");
  });

  test("an extension beyond the cap is refused with a reason", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `cap-${Date.now().toString(36)}`);
    await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });

    // The route caps a single request at the same 14 days the engine allows in total, so one
    // request can never exceed the cap — only a second one can. That is what is checked here.
    const toTheCap = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial/extend`, { hours: 14 * 24 });
    expect(toTheCap.statusCode, toTheCap.body).toBe(200);

    const overTheCap = await admin.send("POST", `/v1/admin/workspaces/${ws}/trial/extend`, { hours: 1 });
    expect(overTheCap.statusCode).toBe(409);
    expect(overTheCap.json().code).toBe("trial_extension_refused");
    expect(typeof overTheCap.json().fix).toBe("string");
  });
});

describe("grants are grants, not payments", () => {
  test("a grant entitles the plan and is reported as a grant", async () => {
    // Stepped up: revoking the grant at the end is a destructive action (ADR-103 §5).
    const admin = await adminWith(stack, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `grt-${Date.now().toString(36)}`);

    const granted = await admin.send("POST", `/v1/admin/workspaces/${ws}/grants`, {
      planKey: "agency",
      planVersion: 1,
      reason: "Enterprise agreement signed with the customer.",
    });
    expect(granted.statusCode, granted.body).toBe(201);

    const state = await admin.get(`/v1/admin/workspaces/${ws}`);
    expect(state.json().entitlement.planKey).toBe("agency");
    expect(state.json().entitlement.source).toBe("grant");
    // Nothing anywhere claims this was paid for.
    expect(JSON.stringify(state.json())).not.toMatch(/paid|invoice|transaction|paddle/i);

    const revoked = await admin.send("DELETE", `/v1/admin/workspaces/${ws}/grants/${granted.json().id}`);
    expect(revoked.statusCode).toBe(204);
    expect((await admin.get(`/v1/admin/workspaces/${ws}`)).json().entitlement.planKey).toBe("free");
  });

  test("a grant with no stated reason is refused", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `noreason-${Date.now().toString(36)}`);

    const res = await admin.send("POST", `/v1/admin/workspaces/${ws}/grants`, {
      planKey: "agency",
      planVersion: 1,
      reason: "",
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("administrators cannot escalate themselves", () => {
  test("an administrator may not change or revoke their own grant", async () => {
    // Stepped up, so the refusal is for acting on oneself and not for a missing code.
    const admin = await adminWith(stack, "superadmin");

    const self = await admin.send("POST", "/v1/admin/admins", {
      userId: admin.userId,
      roleKey: "superadmin",
    });
    expect(self.statusCode).toBe(403);
    expect(self.json().code).toBe("admin_forbidden");

    const selfRevoke = await admin.send("DELETE", `/v1/admin/admins/${admin.userId}`);
    expect(selfRevoke.statusCode).toBe(403);
    expect(selfRevoke.json().code).toBe("admin_forbidden");
  });

  test("granting access needs a verified address", async () => {
    const admin = await adminWith(stack, "superadmin");
    const unverified = await signUp(stack.app);

    const res = await admin.send("POST", "/v1/admin/admins", {
      userId: unverified.userId,
      roleKey: "support",
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("email_not_verified");
  });

  test("a granted administrator appears in the list with their role", async () => {
    const admin = await adminWith(stack, "superadmin");
    const other = await signUp(stack.app);
    await stack.db.platform.execute(sql`update users set email_verified = true where id = ${other.userId}`);

    expect(
      (await admin.send("POST", "/v1/admin/admins", { userId: other.userId, roleKey: "billing" })).statusCode,
    ).toBe(201);

    const list = await admin.get("/v1/admin/admins");
    expect(list.statusCode, list.body).toBe(200);
    const found = (list.json().admins as { userId: string; roleKey: string }[]).find((a) => a.userId === other.userId);
    expect(found?.roleKey).toBe("billing");
    expect((list.json().roles as { key: string }[]).map((r) => r.key)).toContain("superadmin");

    expect((await admin.send("DELETE", `/v1/admin/admins/${other.userId}`)).statusCode).toBe(204);
    const after = await admin.get("/v1/admin/admins");
    expect((after.json().admins as { userId: string }[]).some((a) => a.userId === other.userId)).toBe(false);
  });
});

describe("the audit trail carries no secrets", () => {
  test("no entry contains a token, a cookie or a password", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `aud-${Date.now().toString(36)}`);
    await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });

    const audit = await admin.get("/v1/admin/audit");
    const body = JSON.stringify(audit.json());
    expect(body).not.toMatch(/password|secret|session_token|wk_live_|csrf/i);
    // The address is hashed, never stored as written.
    expect(body).not.toContain(customer.email);
  });

  test("an entry names the permission the actor used", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const customer = await signUp(stack.app);
    const ws = await workspaceFor(customer, `perm-${Date.now().toString(36)}`);
    await admin.send("POST", `/v1/admin/workspaces/${ws}/trial`, { planKey: "business" });

    const audit = await admin.get("/v1/admin/audit");
    const entry = (audit.json().entries as { action: string; permission: string }[]).find(
      (e) => e.action === "trial.activate",
    );
    expect(entry?.permission).toBe("trials.activate");
  });
});

describe("lists are searchable and paginated", () => {
  test("users and workspaces page with a cursor and filter by search", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const slug = `pg-${Date.now().toString(36)}`;
    const customer = await signUp(stack.app);
    await workspaceFor(customer, slug);

    const firstPage = await admin.get("/v1/admin/users?limit=1");
    expect(firstPage.statusCode, firstPage.body).toBe(200);
    expect(firstPage.json().users).toHaveLength(1);
    expect(firstPage.json().hasMore).toBe(true);

    const cursor = (firstPage.json().users as { id: string }[])[0]?.id;
    const secondPage = await admin.get(`/v1/admin/users?limit=1&after=${cursor}`);
    expect((secondPage.json().users as { id: string }[])[0]?.id).not.toBe(cursor);

    const searched = await admin.get(`/v1/admin/workspaces?search=${slug}`);
    expect(searched.statusCode, searched.body).toBe(200);
    const slugs = (searched.json().workspaces as { slug: string }[]).map((w) => w.slug);
    expect(slugs).toEqual([slug]);

    const byEmail = await admin.get(`/v1/admin/users?search=${encodeURIComponent(customer.email)}`);
    expect((byEmail.json().users as { email: string }[]).map((u) => u.email)).toEqual([customer.email]);
  });

  test("a user row carries no credential material", async () => {
    const admin = await signUp(stack.app);
    await makeAdmin(admin, "superadmin");
    const list = await admin.get("/v1/admin/users?limit=5");
    expect(JSON.stringify(list.json())).not.toMatch(/password|secret|backup_codes|session/i);
  });
});
