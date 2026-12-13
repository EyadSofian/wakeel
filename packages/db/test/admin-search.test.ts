import { newId } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  createDatabase,
  type Database,
  likeContains,
  listPlatformUsers,
  listPlatformWorkspaces,
  sql,
  userSearchFilter,
  workspaceSearchFilter,
} from "../src";

/**
 * Back Office search (ADR-103 §6): a typed term is matched as text, never as a pattern, and the
 * substring match is served by trigram indexes rather than a scan of every account.
 */

const urls = inject("db");
let db: Database;
const tag = newId("usr").slice(-10);

const insertUser = (name: string, email: string) =>
  db.platform.execute(
    sql`insert into users (id, email, name, email_verified) values (${newId("usr")}, ${email}, ${name}, true)`,
  );

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 4 });
});

afterAll(async () => {
  await db?.close();
});

describe("likeContains", () => {
  test("escapes the three characters LIKE gives meaning to, and wraps the term", () => {
    expect(likeContains("plain")).toBe("%plain%");
    expect(likeContains("50%_off")).toBe("%50\\%\\_off%");
    expect(likeContains("a\\b")).toBe("%a\\\\b%");
  });

  test("an Arabic or mixed-direction term passes through untouched", () => {
    expect(likeContains("عيادة Riyadh")).toBe("%عيادة Riyadh%");
  });
});

describe("a search term is text, not a pattern", () => {
  test("an underscore matches an underscore, not any character", async () => {
    await insertUser(`${tag} a_b`, `${tag}-1@example.test`);
    await insertUser(`${tag} axb`, `${tag}-2@example.test`);
    const found = await listPlatformUsers(db.platform, { search: `${tag} a_b` });
    expect(found.users.map((u) => u.name)).toEqual([`${tag} a_b`]);
  });

  test("a percent sign matches a percent sign, and a lone wildcard does not match everyone", async () => {
    await insertUser(`${tag} 100% sure`, `${tag}-3@example.test`);
    await insertUser(`${tag} 1000 sure`, `${tag}-4@example.test`);
    const percent = await listPlatformUsers(db.platform, { search: `${tag} 100%` });
    expect(percent.users.map((u) => u.name)).toEqual([`${tag} 100% sure`]);

    const lone = await listPlatformUsers(db.platform, { search: "%" });
    expect(lone.users.every((u) => `${u.name}${u.email}`.includes("%"))).toBe(true);
    const underscore = await listPlatformUsers(db.platform, { search: "_" });
    expect(underscore.users.every((u) => `${u.name}${u.email}`.includes("_"))).toBe(true);
  });

  test("a backslash does not escape the pattern's own terminator", async () => {
    await expect(listPlatformUsers(db.platform, { search: "\\" })).resolves.toBeDefined();
    await expect(listPlatformWorkspaces(db.platform, { search: "100\\" }, new Date())).resolves.toBeDefined();
  });

  test("workspaces are matched the same way, by name or slug", async () => {
    const owner = newId("usr");
    await db.platform.execute(
      sql`insert into users (id, email, name, email_verified) values (${owner}, ${`${owner}@example.test`}, 'Owner', true)`,
    );
    const slugA = `w-${tag.toLowerCase()}-a`;
    await db.platform.execute(
      sql`insert into workspaces (id, name, slug, plan) values (${newId("ws")}, ${`${tag} 50%_off`}, ${slugA}, 'free')`,
    );
    await db.platform.execute(
      sql`insert into workspaces (id, name, slug, plan) values (${newId("ws")}, ${`${tag} 50xxoff`}, ${`${slugA}b`}, 'free')`,
    );
    const found = await listPlatformWorkspaces(db.platform, { search: `${tag} 50%_off` }, new Date());
    expect(found.workspaces.map((w) => w.name)).toEqual([`${tag} 50%_off`]);
  });
});

describe("the substring match is index-backed", () => {
  /** The plan Postgres picks for the exact filter the list uses, with a scan the planner may not choose. */
  async function plan(filter: ReturnType<typeof sql>, table: "users" | "workspaces"): Promise<string> {
    return db.platform.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      const rows = (await tx.execute(sql`explain select 1 from ${sql.raw(table)} x where ${filter}`)).rows as Record<
        string,
        string
      >[];
      return rows.map((r) => Object.values(r)[0]).join("\n");
    });
  }

  beforeAll(async () => {
    // Enough rows that the plan is about the index and not about a table of three.
    await db.platform.execute(sql`
      insert into users (id, email, name, email_verified)
      select 'usr_' || substr(md5(g::text), 1, 26), 'bulk' || g || '-${sql.raw(tag.toLowerCase())}@example.test', 'Bulk person ' || g, true
      from generate_series(1, 400) g
      on conflict do nothing`);
    await db.platform.execute(sql`analyze users`);
    await db.platform.execute(sql`analyze workspaces`);
  });

  test("a user search reads the trigram indexes on email and name", async () => {
    const text = await plan(userSearchFilter("person 1", "x"), "users");
    expect(text).toMatch(/Bitmap Index Scan on users_email_trgm_idx/);
    expect(text).toMatch(/Bitmap Index Scan on users_name_trgm_idx/);
    console.info(`EXPLAIN users:\n${text}`);
  });

  test("a workspace search reads the trigram indexes on name and slug", async () => {
    const text = await plan(workspaceSearchFilter("oasis", "x"), "workspaces");
    expect(text).toMatch(/Bitmap Index Scan on workspaces_name_trgm_idx/);
    expect(text).toMatch(/Bitmap Index Scan on workspaces_slug_trgm_idx/);
    console.info(`EXPLAIN workspaces:\n${text}`);
  });
});
