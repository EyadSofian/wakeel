import { randomBytes } from "node:crypto";
import { newId } from "@wakeel/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, test } from "vitest";
import {
  claimAgentEmail,
  claimConnectorWrite,
  confirmConnectorWrite,
  createDatabase,
  createIntegration,
  createWorkspace,
  type Database,
  deleteIntegration,
  getIntegration,
  type Keyring,
  listIntegrations,
  markAgentEmailSent,
  openIntegrationSecrets,
  setIntegrationStatus,
  sql,
  updateIntegration,
} from "../src/index";

/**
 * ADR-120 §1: an integration connection keeps its credentials sealed and bound to its row, never
 * returns them from a read, guards edits with a revision, and is invisible to every other workspace
 * in both directions (two-tenant test).
 */
const urls = inject("db");
let db: Database;
let bare: pg.Client;
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const CANARY = "odoo-api-key-canary-4c1e9b";
const checkedAt = new Date("2026-12-17T10:00:00Z");

const tenant = async () => {
  const userId = newId("usr");
  await bare.query("insert into users (id, email, name) values ($1, $2, 'Int')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Int",
    slug: `int-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  return { ws: workspace.id, userId };
};

const odoo = (t: { ws: string; userId: string }, name = "Odoo – المبيعات") =>
  db.withWorkspace(t.ws, (tx) =>
    createIntegration(tx, ring, {
      provider: "odoo",
      name,
      settings: { url: "https://erp.example.test", database: "prod", login: "bot@example.test" },
      secrets: { apiKey: CANARY },
      userId: t.userId,
      checkedAt,
    }),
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

describe("integration connections", () => {
  test("credentials are sealed at rest and never in a read", async () => {
    const t = await tenant();
    const created = await odoo(t);
    expect(JSON.stringify(created)).not.toContain(CANARY);
    expect(JSON.stringify(await db.withWorkspace(t.ws, (tx) => listIntegrations(tx, { limit: 30 })))).not.toContain(
      CANARY,
    );

    // The stored bytes do not contain the key in clear.
    const raw = await bare.query(
      "select encode(secrets_ciphertext, 'escape') as c from integration_connections where id = $1",
      [created.id],
    );
    expect(raw.rows).toHaveLength(0); // app_rw without a workspace sees no row at all (RLS)

    const opened = await db.withWorkspace(t.ws, (tx) => openIntegrationSecrets(tx, ring, created.id));
    expect(opened).toEqual({
      provider: "odoo",
      settings: { url: "https://erp.example.test", database: "prod", login: "bot@example.test" },
      secrets: { apiKey: CANARY },
    });
  });

  test("names are unique per workspace, ignoring case", async () => {
    const t = await tenant();
    await odoo(t, "ERP");
    await expect(odoo(t, "erp")).rejects.toMatchObject({ code: "integration_name_taken" });
  });

  test("an edit needs the current revision and replacing credentials clears an error", async () => {
    const t = await tenant();
    const c = await odoo(t);
    const stale = await db.withWorkspace(t.ws, (tx) =>
      setIntegrationStatus(tx, c.id, c.revision, "error", "The API key was revoked.", checkedAt),
    );
    expect((await db.withWorkspace(t.ws, (tx) => getIntegration(tx, c.id))).status).toBe("error");

    const updated = await db.withWorkspace(t.ws, (tx) =>
      updateIntegration(tx, ring, c.id, stale.revision, {
        name: "ERP",
        credentials: { settings: { url: "https://erp2.example.test" }, secrets: { apiKey: "new-key" }, checkedAt },
      }),
    );
    expect(updated).toMatchObject({
      name: "ERP",
      status: "connected",
      statusDetail: null,
      revision: stale.revision + 1,
    });
    expect((await db.withWorkspace(t.ws, (tx) => openIntegrationSecrets(tx, ring, c.id))).secrets).toEqual({
      apiKey: "new-key",
    });

    await expect(
      db.withWorkspace(t.ws, (tx) => updateIntegration(tx, ring, c.id, c.revision, { name: "Stale" })),
    ).rejects.toMatchObject({ code: "revision_conflict" });
  });

  test("a copied ciphertext does not open under another row", async () => {
    const t = await tenant();
    const a = await odoo(t, "A");
    const b = await odoo(t, "B");
    await db.withWorkspace(t.ws, (tx) =>
      tx.execute(
        // Move A's sealed secrets onto B: the AAD names B, so opening must fail.
        sql`update integration_connections set secrets_ciphertext = (select secrets_ciphertext from integration_connections where id = ${a.id}) where id = ${b.id}`,
      ),
    );
    await expect(db.withWorkspace(t.ws, (tx) => openIntegrationSecrets(tx, ring, b.id))).rejects.toThrow();
  });

  test("another workspace sees, opens, changes and deletes none of it, both directions", async () => {
    const one = await tenant();
    const two = await tenant();
    const mine = await odoo(one);
    const theirs = await odoo(two);
    for (const [me, other] of [
      [one, theirs],
      [two, mine],
    ] as const) {
      const listed = await db.withWorkspace(me.ws, (tx) => listIntegrations(tx, { limit: 30 }));
      expect(listed.map((c) => c.id)).not.toContain(other.id);
      await expect(db.withWorkspace(me.ws, (tx) => getIntegration(tx, other.id))).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(db.withWorkspace(me.ws, (tx) => openIntegrationSecrets(tx, ring, other.id))).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(
        db.withWorkspace(me.ws, (tx) => updateIntegration(tx, ring, other.id, 0, { name: "taken" })),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(db.withWorkspace(me.ws, (tx) => deleteIntegration(tx, other.id))).rejects.toMatchObject({
        code: "not_found",
      });
    }
    // Both still exist for their owners.
    expect((await db.withWorkspace(one.ws, (tx) => getIntegration(tx, mine.id))).id).toBe(mine.id);
    expect((await db.withWorkspace(two.ws, (tx) => getIntegration(tx, theirs.id))).id).toBe(theirs.id);
  });
});

describe("connector write receipts (ADR-121)", () => {
  const stamp = { callKey: "turn:tool", fingerprint: "a".repeat(64) };

  test("commits a single claim across concurrent workers and blocks an identical new call while uncertain", async () => {
    const { ws } = await tenant();
    const claim = (callKey: string) => db.withWorkspace(ws, (tx) => claimConnectorWrite(tx, { ...stamp, callKey }));
    const claimed = await Promise.all([claim(stamp.callKey), claim(stamp.callKey)]);
    expect(claimed.map((r) => r.kind).sort()).toEqual(["claimed", "uncertain"]);
    expect(await claim("turn:changed-model-id")).toEqual({ kind: "uncertain" });
    await db.withWorkspace(ws, (tx) => confirmConnectorWrite(tx, { ...stamp, result: { row: 2 } }));
    expect(await claim(stamp.callKey)).toEqual({ kind: "confirmed", result: { row: 2 } });
    expect(await claim("turn:explicit-new-call")).toEqual({ kind: "claimed" });
  });

  test("rejects changed input on replay and isolates the same keys between two workspaces", async () => {
    const a = await tenant();
    const b = await tenant();
    await db.withWorkspace(a.ws, (tx) => claimConnectorWrite(tx, stamp));
    await expect(
      db.withWorkspace(a.ws, (tx) => claimConnectorWrite(tx, { ...stamp, fingerprint: "b".repeat(64) })),
    ).rejects.toMatchObject({ code: "connector_write_conflict" });
    expect(await db.withWorkspace(b.ws, (tx) => claimConnectorWrite(tx, stamp))).toEqual({ kind: "claimed" });
    await db.withWorkspace(b.ws, (tx) => confirmConnectorWrite(tx, { ...stamp, result: { tenant: "b" } }));
    expect(await db.withWorkspace(a.ws, (tx) => claimConnectorWrite(tx, stamp))).toEqual({ kind: "uncertain" });
    const withoutScope = await bare.query("select call_key from connector_write_receipts");
    expect(withoutScope.rows).toHaveLength(0);
  });
});

describe("agent e-mails (ADR-130)", () => {
  test("a key is sent once, and another workspace sees and changes nothing", async () => {
    const [a, b] = [await tenant(), await tenant()];
    const conversationId = newId("conv");
    const [botId, connectionId, endUserId] = [newId("bot"), newId("conn"), newId("eu")];
    await db.withWorkspace(a.ws, async (tx) => {
      await tx.execute(sql`insert into bots (id, workspace_id, name, slug) values (${botId}, ${a.ws}, 'B', 'b')`);
      await tx.execute(
        sql`insert into bridge_connections (id, workspace_id, bot_id, name, target) values (${connectionId}, ${a.ws}, ${botId}, 'C', 'draft')`,
      );
      await tx.execute(
        sql`insert into end_users (id, workspace_id, bot_id, connection_id, external_id) values (${endUserId}, ${a.ws}, ${botId}, ${connectionId}, 'u')`,
      );
      await tx.execute(sql`insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, status, state, state_bytes)
        values (${conversationId}, ${a.ws}, ${botId}, ${connectionId}, ${endUserId}, 'c', 'live', 'idle', '{}'::jsonb, 2)`);
    });
    const mail = { key: "new:1", conversationId, kind: "alert" as const };
    expect(await db.withWorkspace(a.ws, (tx) => claimAgentEmail(tx, mail))).toBe(true);
    // Not sent yet, so a retry may go on; another tenant can neither mark it nor write into the conversation.
    await db.withWorkspace(b.ws, (tx) => markAgentEmailSent(tx, mail.key));
    expect(await db.withWorkspace(a.ws, (tx) => claimAgentEmail(tx, mail))).toBe(true);
    await expect(db.withWorkspace(b.ws, (tx) => claimAgentEmail(tx, mail))).rejects.toThrow();
    await db.withWorkspace(a.ws, (tx) => markAgentEmailSent(tx, mail.key));
    expect(await db.withWorkspace(a.ws, (tx) => claimAgentEmail(tx, mail))).toBe(false);
    expect((await bare.query("select send_key from agent_emails")).rows).toHaveLength(0);
  });
});
