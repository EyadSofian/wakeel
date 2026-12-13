import { sql } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Admin, adminWith, customerWorkspace, signInAgain } from "./admin-helpers";
import { type Stack, signUp, startStack } from "./stack";
import { totp } from "./totp";

/**
 * Step-up (ADR-103 §5): the destructive Back Office actions need a two-step code entered in the
 * last five minutes in this session. Everything else an administrator does does not.
 */

let stack: Stack;
let clock = new Date("2026-12-13T10:00:00.000Z").getTime();
const advance = (ms: number) => {
  clock += ms;
};

beforeAll(async () => {
  stack = await startStack({ now: () => new Date(clock) });
});

afterAll(async () => {
  await stack?.stop();
});

const REASON = { reason: "Confirmed abuse from this account." };

async function verifiedPerson() {
  const person = await signUp(stack.app);
  await stack.db.platform.execute(sql`update users set email_verified = true where id = ${person.userId}`);
  return person;
}

const suspended = async (userId: string) =>
  (
    (await stack.db.platform.execute(sql`select suspended_at from users where id = ${userId}`)).rows[0] as {
      suspended_at: Date | null;
    }
  ).suspended_at !== null;

describe("a destructive action needs a fresh code", () => {
  test("without one it is refused with a code that says what to do, and nothing changes", async () => {
    const admin = await adminWith(stack, "superadmin", { stepUp: false });
    const person = await verifiedPerson();

    const res = await admin.send("POST", `/v1/admin/users/${person.userId}/suspend`, REASON);
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().code).toBe("admin_step_up_required");
    expect(res.json().fix).toMatch(/authenticator/i);
    expect(await suspended(person.userId)).toBe(false);
  });

  test("every action in the policy asks for it", async () => {
    const admin = await adminWith(stack, "superadmin", { stepUp: false });
    const person = await verifiedPerson();
    const { workspaceId } = await customerWorkspace(stack);
    const ids = { sub: "sub_00000000000000000000000000", grant: "egr_00000000000000000000000000" };
    const actions: [string, "POST" | "DELETE", unknown?][] = [
      [`/v1/admin/users/${person.userId}/suspend`, "POST", REASON],
      [`/v1/admin/users/${person.userId}/unsuspend`, "POST", REASON],
      [`/v1/admin/subscriptions/${ids.sub}/suspend`, "POST", REASON],
      [`/v1/admin/subscriptions/${ids.sub}/cancel`, "POST", REASON],
      [`/v1/admin/workspaces/${workspaceId}/grants/${ids.grant}`, "DELETE"],
      ["/v1/admin/admins", "POST", { userId: person.userId, roleKey: "support" }],
      [`/v1/admin/admins/${person.userId}`, "DELETE"],
      ["/v1/admin/plans/versions/pln_00000000000000000000000000/retire", "POST", REASON],
    ];
    for (const [url, method, body] of actions) {
      const res = await admin.send(method, url, body);
      expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(403);
      expect(res.json().code, `${method} ${url}`).toBe("admin_step_up_required");
    }
  });

  test("a code opens them, and the step-up is in the audit trail", async () => {
    const admin = await adminWith(stack, "superadmin", { stepUp: false });
    const person = await verifiedPerson();

    const stepped = await admin.send("POST", "/v1/admin/step-up", { code: totp(admin.secret) });
    expect(stepped.statusCode, stepped.body).toBe(204);
    const res = await admin.send("POST", `/v1/admin/users/${person.userId}/suspend`, REASON);
    expect(res.statusCode, res.body).toBe(200);
    expect(await suspended(person.userId)).toBe(true);

    const entry = await stack.db.platform.execute(
      sql`select action from admin_audit_log where actor_user_id = ${admin.userId} order by created_at`,
    );
    expect((entry.rows as { action: string }[]).map((r) => r.action)).toEqual(["admin.step_up", "user.suspend"]);
  });

  test("reads and reversible actions do not ask", async () => {
    const admin = await adminWith(stack, "superadmin", { stepUp: false });
    const person = await verifiedPerson();
    expect((await admin.get("/v1/admin/users")).statusCode).toBe(200);
    const signOut = await admin.send("POST", `/v1/admin/users/${person.userId}/sign-out`, REASON);
    expect(signOut.statusCode, signOut.body).toBe(200);
  });
});

describe("what a step-up is worth", () => {
  test("it lasts five minutes", async () => {
    const admin = await adminWith(stack, "superadmin");
    const first = await verifiedPerson();
    const second = await verifiedPerson();

    advance(4 * 60_000);
    expect((await admin.send("POST", `/v1/admin/users/${first.userId}/suspend`, REASON)).statusCode).toBe(200);

    advance(61_000);
    const late = await admin.send("POST", `/v1/admin/users/${second.userId}/suspend`, REASON);
    expect(late.statusCode, late.body).toBe(403);
    expect(late.json().code).toBe("admin_step_up_required");
  });

  test("it belongs to the session that entered the code, not to the person", async () => {
    const admin = await adminWith(stack, "superadmin");
    const elsewhere = await signInAgain(stack, admin);
    const person = await verifiedPerson();

    const res = await elsewhere.send("POST", `/v1/admin/users/${person.userId}/suspend`, REASON);
    expect(res.statusCode, res.body).toBe(403);
    expect(res.json().code).toBe("admin_step_up_required");
  });

  test("a wrong code is refused, and five wrong codes stop even a right one for a while", async () => {
    const admin: Admin = await adminWith(stack, "superadmin", { stepUp: false });
    const wrong = totp(admin.secret) === "000000" ? "111111" : "000000";

    const first = await admin.send("POST", "/v1/admin/step-up", { code: wrong });
    expect(first.statusCode, first.body).toBe(401);
    expect(first.json().code).toBe("two_factor_failed");
    for (let i = 0; i < 4; i++) await admin.send("POST", "/v1/admin/step-up", { code: wrong });

    const blocked = await admin.send("POST", "/v1/admin/step-up", { code: totp(admin.secret) });
    expect(blocked.statusCode, blocked.body).toBe(429);
    expect(blocked.json().code).toBe("rate_limited");
  });

  test("a code that is not six digits is a validation error, before any check", async () => {
    const admin = await adminWith(stack, "superadmin", { stepUp: false });
    const res = await admin.send("POST", "/v1/admin/step-up", { code: "12ab" });
    expect(res.statusCode).toBe(400);
  });

  test("a customer cannot step up", async () => {
    const customer = await signUp(stack.app);
    const res = await customer.send("POST", "/v1/admin/step-up", { code: "123456" });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("admin_forbidden");
  });
});
