import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import { AGENT_RESTORE_DAYS, archiveBot, createBot, createDatabase, createWorkspace, type Database } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { purgeArchivedAgents } from "../src/turn/agent-purge";

/** ADR-090: the hourly `agent-purge` job, against real Postgres and two workspaces. */
let database: StartedTestDatabase;
let db: Database;

const NOW = new Date("2026-12-12T10:00:00Z");
const DAY = 86_400_000;

async function workspaceWithBots(names: string[]) {
  const userId = newId("usr");
  await superuserQuery(database.urls, "insert into users (id, email, name) values ($1, $2, 'Builder')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, {
    name: "Purge",
    slug: `p-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const bots = await db.withWorkspace(workspace.id, async (tx) => {
    const made = [];
    for (const name of names)
      made.push(await createBot(tx, { name, slug: `${name}-${randomBytes(3).toString("hex")}`, createdBy: userId }));
    return made;
  });
  return { ws: workspace.id, bots };
}

const botIds = async () =>
  ((await superuserQuery(database.urls, "select id from bots", [])) as { id: string }[]).map((r) => r.id);

beforeAll(async () => {
  database = await startTestDatabase();
  db = createDatabase({ url: database.urls.rw, maxConnections: 4 });
});

afterAll(async () => {
  await db?.close();
  await database?.stop();
});

describe("agent-purge", () => {
  test("deletes agents past the restore window in every workspace, keeps the rest, and audits each", async () => {
    const a = await workspaceWithBots(["old", "recent", "live"]);
    const b = await workspaceWithBots(["old"]);
    const [aOld, aRecent, aLive] = a.bots;
    const [bOld] = b.bots;
    if (!aOld || !aRecent || !aLive || !bOld) throw new Error("bots were not created");
    const past = new Date(NOW.getTime() - (AGENT_RESTORE_DAYS + 1) * DAY);
    await db.withWorkspace(a.ws, async (tx) => {
      await archiveBot(tx, aOld.id, past);
      await archiveBot(tx, aRecent.id, new Date(NOW.getTime() - 2 * DAY));
    });
    await db.withWorkspace(b.ws, (tx) => archiveBot(tx, bOld.id, past));

    expect(await purgeArchivedAgents(db, NOW)).toBe(2);
    const left = await botIds();
    expect(left).toEqual(expect.arrayContaining([aRecent.id, aLive.id]));
    expect(left).not.toContain(aOld.id);
    expect(left).not.toContain(bOld.id);

    const audit = (await superuserQuery(
      database.urls,
      "select workspace_id, target_id, actor_type from audit_log where action = 'bot.purged' order by workspace_id",
      [],
    )) as { workspace_id: string; target_id: string; actor_type: string }[];
    expect(audit).toEqual(
      expect.arrayContaining([
        { workspace_id: a.ws, target_id: aOld.id, actor_type: "system" },
        { workspace_id: b.ws, target_id: bOld.id, actor_type: "system" },
      ]),
    );
    expect(audit).toHaveLength(2);

    // A second run finds nothing: the job is safe to repeat.
    expect(await purgeArchivedAgents(db, NOW)).toBe(0);
  });
});
