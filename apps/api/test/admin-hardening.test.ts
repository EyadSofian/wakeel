import { createHash, createHmac } from "node:crypto";
import {
  AdminAuditPage,
  AdminList,
  AdminMe,
  AdminWorkspaceState,
  newId,
  PlatformActivity,
  PlatformOverview,
  PlatformUserList,
  PlatformWorkspaceList,
} from "@wakeel/contracts";
import { createDatabase, type Database, grantAdmin, sql } from "@wakeel/db";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "vitest";
import { adminWith, customerWorkspace } from "./admin-helpers";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * The Back Office's integrity rules (ADR-103) over HTTP: an administrative change and its audit
 * entry commit together or not at all; the caller's address is kept only as a keyed hash; nobody
 * hands out more authority than they hold; and a malformed id in a path is refused by its schema.
 */

let stack: Stack;
/** A superuser handle, only to install the fault below. The api never connects like this. */
let su: Database;

beforeAll(async () => {
  stack = await startStack({});
  su = createDatabase({ url: stack.pg.urls.superuser });
});

afterAll(async () => {
  await su?.close();
  await stack?.stop();
});

/** Makes every insert into the admin audit trail fail, as a full disk or a lost connection would. */
async function breakAuditTrail() {
  await su.platform.execute(sql`
    create or replace function test_refuse_admin_audit() returns trigger language plpgsql as $$
    begin raise exception 'the audit store is unavailable'; end $$`);
  await su.platform.execute(sql`
    create trigger test_refuse_admin_audit before insert on admin_audit_log
    for each row execute function test_refuse_admin_audit()`);
}

afterEach(async () => {
  await su.platform.execute(sql`drop trigger if exists test_refuse_admin_audit on admin_audit_log`);
});

const auditCount = async () =>
  Number(
    ((await stack.db.platform.execute(sql`select count(*)::int as n from admin_audit_log`)).rows[0] as { n: number }).n,
  );

describe("a change and its audit entry commit together", () => {
  test("a suspension whose audit entry fails is not applied, and the sessions survive", async () => {
    const admin = await adminWith(stack, "superadmin");
    const person = await signUp(stack.app);
    const entries = await auditCount();

    await breakAuditTrail();
    const res = await admin.send("POST", `/v1/admin/users/${person.userId}/suspend`, {
      reason: "Repeated abuse reports from customers.",
    });
    expect(res.statusCode, res.body).toBe(500);

    const row = (await stack.db.platform.execute(sql`select suspended_at from users where id = ${person.userId}`))
      .rows[0] as { suspended_at: Date | null };
    expect(row.suspended_at).toBeNull();
    expect((await person.get("/v1/auth/session")).json().user?.id).toBe(person.userId);
    expect(await auditCount()).toBe(entries);
  });

  test("a grant inside a workspace whose audit entry fails is not applied", async () => {
    const admin = await adminWith(stack, "superadmin");
    const { workspaceId } = await customerWorkspace(stack);

    await breakAuditTrail();
    const res = await admin.send("POST", `/v1/admin/workspaces/${workspaceId}/grants`, {
      planKey: "agency",
      planVersion: 1,
      reason: "Enterprise agreement signed with the customer.",
    });
    expect(res.statusCode, res.body).toBe(500);

    const state = await stack.db.withWorkspace(workspaceId, (tx) =>
      tx.execute(sql`select count(*)::int as n from entitlement_grants`),
    );
    expect((state.rows[0] as { n: number }).n).toBe(0);
  });

  test("an administrator grant whose audit entry fails is not applied", async () => {
    const admin = await adminWith(stack, "superadmin");
    const person = await signUp(stack.app);
    await stack.db.platform.execute(sql`update users set email_verified = true where id = ${person.userId}`);

    await breakAuditTrail();
    const res = await admin.send("POST", "/v1/admin/admins", { userId: person.userId, roleKey: "support" });
    expect(res.statusCode, res.body).toBe(500);

    const live = await stack.db.platform.execute(
      sql`select 1 from platform_admins where user_id = ${person.userId} and revoked_at is null`,
    );
    expect(live.rows).toHaveLength(0);
  });

  test("with the trail working, the change and the entry are both there", async () => {
    const admin = await adminWith(stack, "superadmin");
    const person = await signUp(stack.app);
    const res = await admin.send("POST", `/v1/admin/users/${person.userId}/sign-out`, {
      reason: "Customer asked for every device to be signed out.",
    });
    expect(res.statusCode, res.body).toBe(200);
    const entry = await stack.db.platform.execute(
      sql`select action from admin_audit_log where target_id = ${person.userId} order by created_at desc limit 1`,
    );
    expect((entry.rows[0] as { action: string }).action).toBe("user.sign_out");
  });
});

describe("the caller's address is a keyed hash", () => {
  test("an entry stores HMAC-SHA256 under the deployment's key, not a plain hash of the address", async () => {
    const admin = await adminWith(stack, "superadmin");
    const person = await signUp(stack.app);
    await admin.send("POST", `/v1/admin/users/${person.userId}/sign-out`, { reason: "Lost laptop reported." });

    const row = (
      await stack.db.platform.execute(
        sql`select ip_hash from admin_audit_log where target_id = ${person.userId} order by created_at desc limit 1`,
      )
    ).rows[0] as { ip_hash: string };
    // Fastify's inject() connects from 127.0.0.1.
    expect(row.ip_hash).toBe(createHmac("sha256", stack.auditIpKey).update("127.0.0.1").digest("hex"));
    expect(row.ip_hash).not.toBe(createHash("sha256").update("127.0.0.1").digest("hex"));
  });
});

describe("nobody grants more than they hold", () => {
  /** A custom role that may manage administrators but holds little else. */
  async function role(key: string, permissions: string[]) {
    await stack.db.platform.execute(sql`
      insert into admin_roles (id, key, name, description, permissions, is_builtin)
      values (${newId("arol")}, ${key}, ${key}, '', ${JSON.stringify(permissions)}::jsonb, false)
      on conflict (key) do nothing`);
  }

  async function verified(): Promise<Browser> {
    const person = await signUp(stack.app);
    await stack.db.platform.execute(sql`update users set email_verified = true where id = ${person.userId}`);
    return person;
  }

  beforeAll(async () => {
    await role("people_ops", ["overview.read", "users.read", "admins.read", "admins.write"]);
    await role("people_viewer", ["overview.read", "users.read"]);
  });

  test("a role with admins.write may grant a role within its own permissions, and no other", async () => {
    const ops = await adminWith(stack, "people_ops");
    const target = await verified();

    for (const roleKey of ["superadmin", "support", "billing"]) {
      const res = await ops.send("POST", "/v1/admin/admins", { userId: target.userId, roleKey });
      expect(res.statusCode, `${roleKey}: ${res.body}`).toBe(403);
      expect(res.json().code).toBe("admin_role_ceiling");
    }
    const ok = await ops.send("POST", "/v1/admin/admins", { userId: target.userId, roleKey: "people_viewer" });
    expect(ok.statusCode, ok.body).toBe(201);
  });

  test("it may not revoke or downgrade someone whose role is above its own", async () => {
    const ops = await adminWith(stack, "people_ops");
    const boss = await adminWith(stack, "superadmin");

    const revoke = await ops.send("DELETE", `/v1/admin/admins/${boss.userId}`);
    expect(revoke.statusCode, revoke.body).toBe(403);
    expect(revoke.json().code).toBe("admin_role_ceiling");

    const downgrade = await ops.send("POST", "/v1/admin/admins", { userId: boss.userId, roleKey: "people_viewer" });
    expect(downgrade.statusCode, downgrade.body).toBe(403);
    expect(downgrade.json().code).toBe("admin_role_ceiling");

    const still = await stack.db.platform.execute(
      sql`select 1 from platform_admins where user_id = ${boss.userId} and revoked_at is null`,
    );
    expect(still.rows).toHaveLength(1);
  });

  test("a superadmin may grant superadmin", async () => {
    const boss = await adminWith(stack, "superadmin");
    const target = await verified();
    const res = await boss.send("POST", "/v1/admin/admins", { userId: target.userId, roleKey: "superadmin" });
    expect(res.statusCode, res.body).toBe(201);
  });

  test("seeding without a ceiling still works for the bootstrap path", async () => {
    const target = await verified();
    await expect(
      grantAdmin(stack.db.platform, { userId: target.userId, roleKey: "support", grantedBy: target.userId }),
    ).resolves.toMatch(/^padm_/);
  });
});

describe("path parameters are parsed", () => {
  test("a malformed id is not found, on every administrative route that takes one", async () => {
    const admin = await adminWith(stack, "superadmin");
    const { workspaceId } = await customerWorkspace(stack);
    const cases: [string, "GET" | "POST" | "DELETE", unknown?][] = [
      ["/v1/admin/workspaces/not-a-workspace", "GET"],
      ["/v1/admin/workspaces/ws_%27%3B--/trial", "POST", { planKey: "business" }],
      [`/v1/admin/workspaces/${workspaceId}/grants/not-a-grant`, "DELETE"],
      ["/v1/admin/admins/not-a-user", "DELETE"],
      ["/v1/admin/users/not-a-user", "GET"],
      ["/v1/admin/users/not-a-user/suspend", "POST", { reason: "A reason that is long enough." }],
      ["/v1/admin/subscriptions/not-a-sub/cancel", "POST", { reason: "A reason that is long enough." }],
      ["/v1/admin/plans/versions/not-a-plan", "GET"],
      ["/v1/admin/plans/Not-A-Key", "GET"],
    ];
    for (const [url, method, body] of cases) {
      const res = method === "GET" ? await admin.get(url) : await admin.send(method, url, body);
      expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(404);
      // Plans keep their own, more specific code for the same answer.
      expect(res.json().code).toMatch(/^(plan_)?not_found$/);
    }
  });
});

describe("every read answers its contract", () => {
  test("each Back Office read parses with the schema the Back Office infers its types from", async () => {
    const admin = await adminWith(stack, "superadmin");
    const { workspaceId } = await customerWorkspace(stack);
    const { workspaceId: plain } = await customerWorkspace(stack);
    await admin.send("POST", `/v1/admin/workspaces/${workspaceId}/trial`, { planKey: "business" });

    const reads = [
      ["/v1/admin/me", AdminMe],
      ["/v1/admin/overview", PlatformOverview],
      ["/v1/admin/overview/activity", PlatformActivity],
      ["/v1/admin/users", PlatformUserList],
      ["/v1/admin/workspaces", PlatformWorkspaceList],
      [`/v1/admin/workspaces/${workspaceId}`, AdminWorkspaceState],
      // No trial, no grant: the entitlement's optional fields are absent in the repository's answer.
      [`/v1/admin/workspaces/${plain}`, AdminWorkspaceState],
      ["/v1/admin/admins?includeRevoked=true", AdminList],
      ["/v1/admin/audit", AdminAuditPage],
    ] as const;
    for (const [url, schema] of reads) {
      const res = await admin.get(url);
      expect(res.statusCode, `${url}: ${res.body}`).toBe(200);
      const parsed = schema.safeParse(res.json());
      expect(parsed.success, `${url}: ${parsed.error?.message}`).toBe(true);
    }
  });
});
