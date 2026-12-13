import { newId } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import { appendAdminAudit, createDatabase, type Database, listAdminAudit, listAdminAuditFacets, sql } from "../src";

/**
 * The Back Office audit list (ADR-103 §7): keyset paging that cannot lose or repeat an entry, and
 * filters by person, workspace, action and date.
 */

const urls = inject("db");
let db: Database;
let alice: string;
let bob: string;
let wsA: string;
let wsB: string;
async function user(name: string): Promise<string> {
  const id = newId("usr");
  await db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${id}, ${`${id}@example.test`}, ${name}, true)`,
  );
  return id;
}
async function workspace(): Promise<string> {
  const id = newId("ws");
  await db.platform.execute(
    sql`insert into workspaces (id, name, slug, plan) values (${id}, 'Audit WS', ${`a-${id.slice(-12).toLowerCase()}`}, 'free')`,
  );
  return id;
}
/** An entry at an exact time, so ties and ranges are deterministic. */
async function entry(actor: string, action: string, at: string, targetWorkspaceId?: string): Promise<string> {
  const id = await appendAdminAudit(db.platform, {
    actorUserId: actor,
    permission: "users.write",
    action,
    targetType: "user",
    targetWorkspaceId,
  });
  await db.platform.execute(sql`update admin_audit_log set created_at = ${at}::timestamptz where id = ${id}`);
  return id;
}

let ids: string[] = [];

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 4 });
  alice = await user("Alice Audit");
  bob = await user("بوب Audit");
  wsA = await workspace();
  wsB = await workspace();
  // Three entries share one instant: the page boundary will fall inside the tie.
  const tie = "2031-03-10T10:00:00.000Z";
  ids = [
    await entry(alice, "user.suspend", "2031-03-12T09:00:00.000Z", wsA),
    await entry(alice, "user.suspend", tie, wsA),
    await entry(bob, "user.unsuspend", tie, wsB),
    await entry(bob, "user.sign_out", tie),
    await entry(alice, "plan.publish", "2031-03-08T09:00:00.000Z"),
    await entry(bob, "user.suspend", "2031-03-06T09:00:00.000Z", wsB),
    await entry(alice, "user.sign_out", "2031-03-04T09:00:00.000Z"),
  ];
});

afterAll(async () => {
  await db?.close();
});

/** Walks every page of a query, three at a time, and returns the ids in the order served. */
async function walk(filter: Parameters<typeof listAdminAudit>[1] = {}): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await listAdminAudit(db.platform, { ...filter, limit: 3, ...(cursor ? { cursor } : {}) });
    seen.push(...result.entries.map((e) => e.id));
    if (!result.hasMore) return seen;
    cursor = result.entries.at(-1)?.id;
  }
  throw new Error("paging did not end");
}

describe("paging", () => {
  test("every entry is served exactly once, newest first, even when a page ends inside a tie", async () => {
    const all = (await walk({ from: new Date("2031-01-01T00:00:00Z"), to: new Date("2031-12-31T00:00:00Z") })).filter(
      (id) => ids.includes(id),
    );
    expect(all).toHaveLength(ids.length);
    expect(new Set(all).size).toBe(ids.length);
    // Newest first; the three tied entries are ordered by id, descending, the tie-break the query declares.
    const dates = (
      await db.platform.execute(
        sql`select id, created_at from admin_audit_log where id = any(${`{${all.join(",")}}`}::text[])`,
      )
    ).rows as { id: string; created_at: Date }[];
    const at = new Map(dates.map((r) => [r.id, new Date(r.created_at).getTime()]));
    const times = all.map((id) => at.get(id) ?? 0);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const tied = all.filter((id) => at.get(id) === new Date("2031-03-10T10:00:00.000Z").getTime());
    expect(tied).toEqual([...tied].sort().reverse());
  });

  test("an unknown cursor is refused, not answered as an empty page", async () => {
    await expect(listAdminAudit(db.platform, { cursor: newId("aal") })).rejects.toMatchObject({
      code: "validation_failed",
    });
  });

  test("hasMore is true only when there is a next page", async () => {
    const page = await listAdminAudit(db.platform, { actorUserId: alice, limit: 4 });
    expect(page.entries).toHaveLength(4);
    expect(page.hasMore).toBe(false);
    const short = await listAdminAudit(db.platform, { actorUserId: alice, limit: 3 });
    expect(short.hasMore).toBe(true);
  });
});

describe("filters", () => {
  test("by person", async () => {
    const result = await walk({ actorUserId: bob });
    expect(result).toHaveLength(3);
    expect(result.every((id) => ids.includes(id))).toBe(true);
  });

  test("by workspace", async () => {
    const result = await walk({ targetWorkspaceId: wsA });
    // Newest first: the 12th, then the tied entry of the 10th.
    expect(result).toEqual([ids[0], ids[1]]);
  });

  test("by action", async () => {
    const result = await walk({ actorUserId: alice, action: "user.suspend" });
    expect(result).toEqual([ids[0], ids[1]]);
  });

  test("by date, from inclusive and to exclusive", async () => {
    const onTheTenth = await walk({
      actorUserId: bob,
      from: new Date("2031-03-10T00:00:00Z"),
      to: new Date("2031-03-11T00:00:00Z"),
    });
    expect(onTheTenth).toHaveLength(2);
    const upToTheTie = await walk({ actorUserId: bob, to: new Date("2031-03-10T10:00:00Z") });
    expect(upToTheTie).toEqual([ids[5]]);
  });

  test("filters combine", async () => {
    const result = await walk({
      actorUserId: alice,
      action: "user.sign_out",
      from: new Date("2031-03-01T00:00:00Z"),
      to: new Date("2031-03-05T00:00:00Z"),
    });
    expect(result).toEqual([ids[6]]);
  });
});

describe("what an entry carries", () => {
  test("names the person, so the screen never shows a bare id", async () => {
    const [first] = (await listAdminAudit(db.platform, { actorUserId: bob, limit: 1 })).entries;
    expect(first).toMatchObject({ actorName: "بوب Audit", actorEmail: expect.stringContaining("@example.test") });
  });

  test("facets list the actions used and the people who acted", async () => {
    const facets = await listAdminAuditFacets(db.platform);
    expect(facets.actions).toEqual(expect.arrayContaining(["plan.publish", "user.sign_out", "user.suspend"]));
    expect([...facets.actions]).toEqual([...facets.actions].sort());
    expect(facets.actors.map((a) => a.id)).toEqual(expect.arrayContaining([alice, bob]));
  });
});

describe("the indexes serve the list", () => {
  /**
   * The plan for the list's ordering (`created_at desc, id desc`, one extra row for hasMore), with
   * and without an action filter. The list is a query builder, so this states its shape rather than
   * reading it back; the property under test is that the declared indexes can serve that shape.
   */
  async function plan(action?: string): Promise<string> {
    return db.platform.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      const where = action === undefined ? sql`` : sql`where action = ${action}`;
      const rows = (
        await tx.execute(
          sql`explain select id from admin_audit_log ${where} order by created_at desc, id desc limit 51`,
        )
      ).rows as Record<string, string>[];
      return rows.map((r) => Object.values(r)[0]).join("\n");
    });
  }

  test("the newest page reads the time index, and an action filter reads the action index", async () => {
    expect(await plan()).toMatch(/admin_audit_log_created_idx/);
    expect(await plan("user.suspend")).toMatch(/admin_audit_log_action_idx/);
  });
});
