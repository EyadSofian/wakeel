import { AppError, newId } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  createDatabase,
  createWorkspace,
  type Database,
  grantAdmin,
  isUserSuspended,
  platformUserDetail,
  recordSignIn,
  sql,
  suspendUser,
  unsuspendUser,
} from "../src/index";

/** People in the Back Office (ADR-098 §5) against real Postgres. */

const urls = inject("db");
let db: Database;
const NOW = new Date();

const code = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (e: unknown) => (e instanceof AppError ? e.code : String(e)),
  );

async function person(sessions = 2) {
  const id = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${id}, ${`${id}@example.test`}, 'Person', true)`,
  );
  for (let i = 0; i < sessions; i++) {
    await db.platform.execute(
      sql`insert into sessions (id, user_id, token, expires_at) values (${newId("ses")}, ${id}, ${newId("ses")}, now() + interval '1 day')`,
    );
  }
  return id;
}

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 6 });
});

afterAll(async () => {
  await db?.close();
});

describe("suspending", () => {
  test("marks the account and deletes every session in one step", async () => {
    const id = await person(3);
    const admin = await person(0);
    expect(await suspendUser(db.platform, { userId: id, by: admin, reason: "Chargeback 12.", now: NOW })).toEqual({
      sessionsEnded: 3,
    });
    expect(await isUserSuspended(db.platform, id)).toBe(true);
    const [left] = (await db.platform.execute(sql`select count(*)::int as n from sessions where user_id = ${id}`)).rows;
    expect(left?.["n"]).toBe(0);
    expect(await code(suspendUser(db.platform, { userId: id, by: admin, reason: "Chargeback 12.", now: NOW }))).toBe(
      "user_state",
    );
  });

  test("refuses a live administrator and an unknown person", async () => {
    const id = await person(1);
    await grantAdmin(db.platform, { userId: id, roleKey: "support", grantedBy: id });
    expect(await code(suspendUser(db.platform, { userId: id, by: id, reason: "Should not work.", now: NOW }))).toBe(
      "user_is_admin",
    );
    expect(
      await code(suspendUser(db.platform, { userId: newId("usr"), by: id, reason: "Nobody here.", now: NOW })),
    ).toBe("not_found");
  });

  test("unsuspending clears it, once", async () => {
    const id = await person(0);
    await suspendUser(db.platform, { userId: id, by: id, reason: "Temporary hold.", now: NOW });
    await unsuspendUser(db.platform, { userId: id, now: NOW });
    expect(await isUserSuspended(db.platform, id)).toBe(false);
    expect(await code(unsuspendUser(db.platform, { userId: id, now: NOW }))).toBe("user_state");
  });
});

describe("the detail", () => {
  test("reads roles through RLS, counts live sessions and the last sign-in", async () => {
    const id = await person(2);
    await createWorkspace(db, { name: "Detail", slug: `d-${id.slice(-12)}`, ownerUserId: id });
    await recordSignIn(db.platform, id, NOW);
    const detail = await platformUserDetail(db, id, NOW);
    expect(detail).toMatchObject({ liveSessions: 2, isAdmin: false, signInMethods: [] });
    expect(detail.lastSignInAt?.getTime()).toBe(NOW.getTime());
    expect(detail.workspaces.map((w) => w.role)).toEqual(["owner"]);
  });
});
