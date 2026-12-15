import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  createBot,
  createDatabase,
  createWorkspace,
  type Database,
  type Keyring,
  openEndUserCredential,
  putEndUserCredential,
  sql,
  upsertEndUser,
} from "../src/index";

/**
 * ADR-107 §2: the end user's credential is sealed at rest, bound to its row, expires, is replaced
 * by a newer send, and is invisible to every other workspace (two-tenant test).
 */
const urls = inject("db");
let db: Database;
let bare: pg.Client;
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const CANARY = "eyJhbGciOiJIUzI1NiJ9.canary-identity-7f3a.sig";
const now = new Date("2026-12-15T10:00:00Z");
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

const tenant = async () => {
  const userId = newId("usr");
  await bare.query("insert into users (id, email, name) values ($1, $2, 'Cred')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Cred",
    slug: `cred-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const bot = await db.withWorkspace(ws, (tx) => createBot(tx, { name: "Studio", slug: "studio", createdBy: userId }));
  const connectionId = newId("conn");
  const user = await db.withWorkspace(ws, async (tx) => {
    await tx.execute(
      sql`insert into bridge_connections (id, workspace_id, bot_id, name, target) values (${connectionId}, ${ws}, ${bot.id}, 'Studio', 'production')`,
    );
    return upsertEndUser(tx, { connectionId, botId: bot.id, externalId: "studio_42", patch: { name: "مي" } });
  });
  return { ws, endUserId: user.id, connectionId, botId: bot.id };
};

const put = (t: Awaited<ReturnType<typeof tenant>>, value: string, expiresAt = later(12)) =>
  db.withWorkspace(t.ws, (tx) =>
    putEndUserCredential(tx, ring, {
      workspaceId: t.ws,
      endUserId: t.endUserId,
      connectionId: t.connectionId,
      value,
      expiresAt,
    }),
  );
const read = (t: Awaited<ReturnType<typeof tenant>>, at = now) =>
  db.withWorkspace(t.ws, (tx) =>
    openEndUserCredential(tx, ring, { workspaceId: t.ws, endUserId: t.endUserId, now: at }),
  );

beforeAll(async () => {
  db = createDatabase({ url: urls.rw, maxConnections: 4 });
  bare = new pg.Client({ connectionString: urls.rw });
  await bare.connect();
});

afterAll(async () => {
  await bare?.end();
  await db?.close();
});

describe("end-user credentials", () => {
  test("are stored sealed and open to the same value", async () => {
    const t = await tenant();
    await put(t, CANARY);
    expect(await read(t)).toBe(CANARY);
    const raw = await db.withWorkspace(
      t.ws,
      async (tx) =>
        (
          await tx.execute(
            sql`select ciphertext::text as c from end_user_credentials where end_user_id = ${t.endUserId}`,
          )
        ).rows as { c: string }[],
    );
    expect(raw).toHaveLength(1);
    expect(raw[0]?.c).not.toContain("canary");
    expect(Buffer.from((raw[0]?.c ?? "").replace(/^\\x/, ""), "hex").toString("latin1")).not.toContain("canary");
  });

  test("a newer send replaces the value; an expired one is absent; null deletes", async () => {
    const t = await tenant();
    await put(t, "first-token");
    await put(t, "second-token", later(2));
    expect(await read(t)).toBe("second-token");
    expect(await read(t, later(3))).toBeUndefined();
    await db.withWorkspace(t.ws, (tx) =>
      putEndUserCredential(tx, ring, {
        workspaceId: t.ws,
        endUserId: t.endUserId,
        connectionId: t.connectionId,
        value: null,
      }),
    );
    expect(await read(t)).toBeUndefined();
  });

  test("a user without one has none", async () => {
    const t = await tenant();
    expect(await read(t)).toBeUndefined();
  });

  test("a ciphertext moved to another user does not open", async () => {
    const a = await tenant();
    await put(a, CANARY);
    const other = await db.withWorkspace(a.ws, (tx) =>
      upsertEndUser(tx, { connectionId: a.connectionId, botId: a.botId, externalId: "studio_43", patch: {} }),
    );
    await db.withWorkspace(a.ws, (tx) =>
      tx.execute(sql`insert into end_user_credentials (end_user_id, workspace_id, connection_id, ciphertext, key_version, expires_at)
        select ${other.id}, workspace_id, connection_id, ciphertext, key_version, expires_at
        from end_user_credentials where end_user_id = ${a.endUserId}`),
    );
    await expect(
      db.withWorkspace(a.ws, (tx) => openEndUserCredential(tx, ring, { workspaceId: a.ws, endUserId: other.id, now })),
    ).rejects.toThrow();
  });
});

describe("end-user credentials across tenants", () => {
  test("another workspace sees, opens and overwrites nothing", async () => {
    const owner = await tenant();
    const other = await tenant();
    await put(owner, CANARY);

    // The other workspace cannot read the row, even by id.
    const seen = await db.withWorkspace(
      other.ws,
      async (tx) =>
        (await tx.execute(sql`select end_user_id from end_user_credentials where end_user_id = ${owner.endUserId}`))
          .rows,
    );
    expect(seen).toEqual([]);
    expect(
      await db.withWorkspace(other.ws, (tx) =>
        openEndUserCredential(tx, ring, { workspaceId: other.ws, endUserId: owner.endUserId, now }),
      ),
    ).toBeUndefined();

    // Nor delete or replace it.
    await db.withWorkspace(other.ws, (tx) =>
      tx.execute(sql`delete from end_user_credentials where end_user_id = ${owner.endUserId}`),
    );
    await expect(
      db.withWorkspace(other.ws, (tx) =>
        putEndUserCredential(tx, ring, {
          workspaceId: other.ws,
          endUserId: owner.endUserId,
          connectionId: owner.connectionId,
          value: "stolen",
          expiresAt: later(1),
        }),
      ),
    ).rejects.toThrow();
    expect(await read(owner)).toBe(CANARY);

    // A connection with no workspace sees nothing at all.
    const rows = await bare.query("select count(*)::int as n from end_user_credentials");
    expect(rows.rows[0].n).toBe(0);
  });
});
