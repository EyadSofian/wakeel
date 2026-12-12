import { randomBytes } from "node:crypto";
import { AppError, newId } from "@wakeel/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  AGENT_RESTORE_DAYS,
  archiveBot,
  createBot,
  createDatabase,
  createWorkspace,
  type Database,
  deleteArchivedBot,
  getBot,
  isBotArchived,
  listBots,
  purgeArchivedBots,
  purgeAt,
  restoreBot,
  sql,
} from "../src/index";

/** ADR-090: archive an agent, restore it, delete it only once archived, purge after the window. */
const urls = inject("db");
let db: Database;
let bare: pg.Client;

const tenant = async () => {
  const userId = newId("usr");
  await bare.query("insert into users (id, email, name) values ($1, $2, 'Builder')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, {
    name: "Archive",
    slug: `a-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const bot = await db.withWorkspace(workspace.id, (tx) =>
    createBot(tx, { name: "Helper", slug: `helper-${randomBytes(3).toString("hex")}`, createdBy: userId }),
  );
  return { ws: workspace.id, userId, bot };
};

const code = async (p: Promise<unknown>) => {
  const e = await p.then(
    () => undefined,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
};

const NOW = new Date("2026-12-12T10:00:00Z");
const DAY = 86_400_000;

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 4 });
  bare = new pg.Client({ connectionString: urls.rw });
  await bare.connect();
});

afterAll(async () => {
  await bare?.end();
  await db?.close();
});

describe("archive and restore", () => {
  test("an archived bot leaves the list and getBot, keeps its draft, and comes back on restore", async () => {
    const t = await tenant();
    await db.withWorkspace(t.ws, (tx) => archiveBot(tx, t.bot.id, NOW));
    await db.withWorkspace(t.ws, async (tx) => {
      expect((await listBots(tx)).map((b) => b.id)).not.toContain(t.bot.id);
      expect(await code(getBot(tx, t.bot.id))).toBe("not_found");
      expect(await isBotArchived(tx, t.bot.id)).toBe(true);
      const docs = await tx.execute(sql`select count(*)::int as n from bot_draft_docs where bot_id = ${t.bot.id}`);
      expect(docs.rows[0]?.["n"]).toBeGreaterThan(0);
    });
    await db.withWorkspace(t.ws, (tx) => restoreBot(tx, t.bot.id, NOW));
    await db.withWorkspace(t.ws, async (tx) => {
      expect((await getBot(tx, t.bot.id)).id).toBe(t.bot.id);
      expect(await isBotArchived(tx, t.bot.id)).toBe(false);
    });
  });

  test("archiving twice or restoring a live bot is not_found", async () => {
    const t = await tenant();
    expect(await code(db.withWorkspace(t.ws, (tx) => restoreBot(tx, t.bot.id, NOW)))).toBe("not_found");
    await db.withWorkspace(t.ws, (tx) => archiveBot(tx, t.bot.id, NOW));
    expect(await code(db.withWorkspace(t.ws, (tx) => archiveBot(tx, t.bot.id, NOW)))).toBe("not_found");
  });

  test("purgeAt is the archive time plus the restore window", () => {
    expect(purgeAt(NOW).getTime() - NOW.getTime()).toBe(AGENT_RESTORE_DAYS * DAY);
  });
});

describe("delete only once archived", () => {
  test("a live bot cannot be deleted; an archived one is deleted with its draft", async () => {
    const t = await tenant();
    expect(await code(db.withWorkspace(t.ws, (tx) => deleteArchivedBot(tx, t.bot.id)))).toBe("agent_not_archived");
    await db.withWorkspace(t.ws, (tx) => archiveBot(tx, t.bot.id, NOW));
    const gone = await db.withWorkspace(t.ws, (tx) => deleteArchivedBot(tx, t.bot.id));
    expect(gone.name).toBe("Helper");
    const left = await bare.query("select count(*)::int as n from bot_draft_docs where bot_id = $1", [t.bot.id]);
    expect(left.rows[0].n).toBe(0);
    expect(await code(db.withWorkspace(t.ws, (tx) => deleteArchivedBot(tx, t.bot.id)))).toBe("not_found");
  });
});

describe("purge", () => {
  test("only bots archived before the cutoff are purged", async () => {
    const t = await tenant();
    const recent = await db.withWorkspace(t.ws, (tx) =>
      createBot(tx, { name: "Recent", slug: `recent-${randomBytes(3).toString("hex")}`, createdBy: t.userId }),
    );
    const old = new Date(NOW.getTime() - (AGENT_RESTORE_DAYS + 1) * DAY);
    await db.withWorkspace(t.ws, async (tx) => {
      await archiveBot(tx, t.bot.id, old);
      await archiveBot(tx, recent.id, new Date(NOW.getTime() - DAY));
    });
    const cutoff = new Date(NOW.getTime() - AGENT_RESTORE_DAYS * DAY);
    const purged = await db.withWorkspace(t.ws, (tx) => purgeArchivedBots(tx, cutoff));
    expect(purged.map((b) => b.id)).toEqual([t.bot.id]);
    await db.withWorkspace(t.ws, async (tx) => {
      expect(await isBotArchived(tx, recent.id)).toBe(true);
      // Running again finds nothing: the job is safe to repeat.
      expect(await purgeArchivedBots(tx, cutoff)).toEqual([]);
    });
  });
});

describe("two tenants", () => {
  test.each(["A → B", "B → A"])("%s: the other tenant cannot archive, restore, delete or purge", async (dir) => {
    const a = await tenant();
    const b = await tenant();
    const [owner, other] = dir === "A → B" ? [a, b] : [b, a];
    await db.withWorkspace(other.ws, async (tx) => {
      expect(await code(archiveBot(tx, owner.bot.id, NOW))).toBe("not_found");
      expect(await isBotArchived(tx, owner.bot.id)).toBe(false);
    });
    await db.withWorkspace(owner.ws, (tx) => archiveBot(tx, owner.bot.id, new Date(NOW.getTime() - 400 * DAY)));
    await db.withWorkspace(other.ws, async (tx) => {
      expect(await code(restoreBot(tx, owner.bot.id, NOW))).toBe("not_found");
      expect(await code(deleteArchivedBot(tx, owner.bot.id))).toBe("not_found");
      expect((await purgeArchivedBots(tx, NOW)).map((x) => x.id)).not.toContain(owner.bot.id);
    });
    await db.withWorkspace(owner.ws, async (tx) => {
      expect(await isBotArchived(tx, owner.bot.id)).toBe(true);
    });
  });
});
