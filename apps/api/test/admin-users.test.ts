import { randomBytes } from "node:crypto";
import { AdminUserDetail } from "@wakeel/contracts";
import { grantAdmin, sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, PASSWORD, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * People in the Back Office over HTTP (ADR-098 §5): who may read and change them, that suspending
 * ends every session and blocks sign-in, that force sign-out ends sessions without blocking, and
 * that nobody can suspend themselves or a live administrator.
 */

let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

async function adminWith(roleKey: string): Promise<Browser> {
  const browser = await signUp(stack.app);
  await stack.db.platform.execute(
    sql`update users set email_verified = true, two_factor_enabled = true where id = ${browser.userId}`,
  );
  await grantAdmin(stack.db.platform, { userId: browser.userId, roleKey, grantedBy: browser.userId });
  return browser;
}

async function customer() {
  const person = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${person.userId}`);
  const ws = await person.send("POST", "/v1/workspaces", {
    name: "عميل Customer",
    slug: `u-${randomBytes(4).toString("hex")}`,
  });
  expect(ws.statusCode, ws.body).toBe(201);
  return person;
}

const signIn = (email: string) =>
  stack.app.inject({
    method: "POST",
    url: "/v1/auth/sign-in",
    headers: { origin: STUDIO },
    payload: { email, password: PASSWORD },
  });

const reason = { reason: "Fraud report 77 under review." };

describe("who may act on people", () => {
  test("a customer gets 403; support and read-only read but cannot change", async () => {
    const target = await customer();
    const person = await customer();
    expect((await person.get(`/v1/admin/users/${target.userId}`)).statusCode).toBe(403);

    for (const role of ["support", "readonly"]) {
      const admin = await adminWith(role);
      expect((await admin.get(`/v1/admin/users/${target.userId}`)).statusCode, role).toBe(200);
      const refused = await admin.send("POST", `/v1/admin/users/${target.userId}/suspend`, reason);
      expect(refused.statusCode, role).toBe(403);
      expect((await admin.send("POST", `/v1/admin/users/${target.userId}/sign-out`, reason)).statusCode).toBe(403);
    }
  });

  test("nobody suspends themselves, and a live administrator must lose the grant first", async () => {
    const admin = await adminWith("superadmin");
    const self = await admin.send("POST", `/v1/admin/users/${admin.userId}/suspend`, reason);
    expect(self.json().code).toBe("admin_forbidden");
    const other = await adminWith("support");
    const res = await admin.send("POST", `/v1/admin/users/${other.userId}/suspend`, reason);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("user_is_admin");
  });
});

describe("the detail", () => {
  test("shows workspaces with roles, sign-in methods, sessions and last sign-in, and no secrets", async () => {
    const admin = await adminWith("readonly");
    const target = await customer();
    const res = await admin.get(`/v1/admin/users/${target.userId}`);
    const detail = AdminUserDetail.parse(res.json());
    expect(detail).toMatchObject({ id: target.userId, signInMethods: ["password"], isAdmin: false, suspendedAt: null });
    expect(detail.liveSessions).toBeGreaterThanOrEqual(1);
    expect(detail.lastSignInAt).not.toBeNull();
    expect(detail.workspaces).toHaveLength(1);
    expect(detail.workspaces[0]).toMatchObject({ name: "عميل Customer", role: "owner" });
    // An allow-list of keys: nothing secret can appear without a test changing on purpose.
    expect(Object.keys(res.json()).sort()).toEqual(
      [
        "createdAt",
        "email",
        "emailVerified",
        "id",
        "isAdmin",
        "lastSignInAt",
        "liveSessions",
        "name",
        "signInMethods",
        "suspendedAt",
        "suspendedReason",
        "twoFactorEnabled",
        "workspaces",
      ].sort(),
    );
    expect(res.body).not.toMatch(/token|secret|backup/i);
  });
});

describe("suspending", () => {
  test("ends every session, refuses sign-in with a code, and unsuspending lets them back in", async () => {
    const admin = await adminWith("superadmin");
    const target = await customer();
    expect((await target.get("/v1/workspaces")).statusCode).toBe(200);

    const res = await admin.send("POST", `/v1/admin/users/${target.userId}/suspend`, reason);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().sessionsEnded).toBeGreaterThanOrEqual(1);

    expect((await target.get("/v1/workspaces")).statusCode).toBe(401);
    const blocked = await signIn(target.email);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json()).toMatchObject({ code: "account_suspended", title: "This account is suspended" });
    expect(blocked.headers["set-cookie"] ?? []).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/session_token=[^;]/)]),
    );

    const detail = AdminUserDetail.parse((await admin.get(`/v1/admin/users/${target.userId}`)).json());
    expect(detail).toMatchObject({ suspendedReason: reason.reason, liveSessions: 0 });
    expect((await admin.send("POST", `/v1/admin/users/${target.userId}/suspend`, reason)).json().code).toBe(
      "user_state",
    );

    expect(
      (await admin.send("POST", `/v1/admin/users/${target.userId}/unsuspend`, { reason: "Report closed, no fraud." }))
        .statusCode,
    ).toBe(204);
    expect((await signIn(target.email)).statusCode).toBe(200);
  });

  test("a reason is required", async () => {
    const admin = await adminWith("superadmin");
    const target = await customer();
    expect((await admin.send("POST", `/v1/admin/users/${target.userId}/suspend`, { reason: "no" })).statusCode).toBe(
      400,
    );
  });
});

describe("force sign-out", () => {
  test("ends sessions but does not block signing in again", async () => {
    const admin = await adminWith("superadmin");
    const target = await customer();
    const res = await admin.send("POST", `/v1/admin/users/${target.userId}/sign-out`, {
      reason: "Lost laptop reported.",
    });
    expect(res.json().sessionsEnded).toBeGreaterThanOrEqual(1);
    expect((await target.get("/v1/workspaces")).statusCode).toBe(401);
    expect((await signIn(target.email)).statusCode).toBe(200);
  });
});

describe("the audit trail", () => {
  test("each change is recorded with the permission used", async () => {
    const admin = await adminWith("superadmin");
    const target = await customer();
    await admin.send("POST", `/v1/admin/users/${target.userId}/sign-out`, reason);
    await admin.send("POST", `/v1/admin/users/${target.userId}/suspend`, reason);
    await admin.send("POST", `/v1/admin/users/${target.userId}/unsuspend`, reason);
    const rows = await stack.db.platform.execute(
      sql`select action, permission, target_id from admin_audit_log where actor_user_id = ${admin.userId} order by created_at`,
    );
    expect(rows.rows).toEqual([
      { action: "user.sign_out", permission: "users.write", target_id: target.userId },
      { action: "user.suspend", permission: "users.write", target_id: target.userId },
      { action: "user.unsuspend", permission: "users.write", target_id: target.userId },
    ]);
  });
});
