import { randomBytes } from "node:crypto";
import type { DatabasePort } from "@wakeel/connectors";
import { AppError, ConnectorToolSpec, newId } from "@wakeel/contracts";
import {
  createDatabase,
  createIntegration,
  createWorkspace,
  type Database,
  getIntegration,
  type Keyring,
} from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { connectorPort } from "../src/agent/connector-port";
import type { AgentTurnContext } from "../src/agent/ports";

/** ADR-137 §3: an agent's lookup in a customer's database, from the tool call to the gateway. */
let started: StartedTestDatabase;
let db: Database;
const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const now = () => new Date("2026-12-25T12:00:00Z");
const PASSWORD = "db-password-canary-77";

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);
afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function workspace() {
  const userId = newId("usr");
  await superuserQuery(started.urls, "insert into users (id, email, name) values ($1, $2, 'Owner')", [
    userId,
    `${userId}@example.test`,
  ]);
  const slug = `lookup-${randomBytes(4).toString("hex")}`;
  const { workspace } = await createWorkspace(db, { name: "Shop", slug, ownerUserId: userId });
  return { ws: workspace.id, userId };
}

async function setup(
  attributes: Record<string, string> | undefined,
  answer: DatabasePort = async () => ({ columns: ["city"], rows: [["القاهرة"]], more: false }),
) {
  const { ws, userId } = await workspace();
  const connection = await db.withWorkspace(ws, (tx) =>
    createIntegration(tx, keyring, {
      provider: "database",
      name: "المتجر",
      settings: { engine: "postgres", host: "db.example.com", port: 5432, database: "shop", username: "reader" },
      secrets: { password: PASSWORD },
      userId,
      checkedAt: now(),
    }),
  );
  const ctx: AgentTurnContext = {
    workspaceId: ws,
    botId: newId("bot"),
    conversationId: newId("conv"),
    turnId: newId("turn"),
    epoch: 1,
    mode: "emulator",
  };
  const tool = ConnectorToolSpec.parse({
    kind: "connector",
    name: "find_order",
    description: "Finds the customer's order.",
    connector: "database",
    action: "query_database",
    connectionId: connection.id,
    fixed: {
      query: "select city from orders where phone = :phone and id = :order_id",
      parameters: [
        { name: "phone", endUser: "phone" },
        { name: "order_id", type: "number", description: "The order's number." },
      ],
      limit: 3,
    },
    input: { type: "object" },
  });
  const asked = vi.fn(answer);
  const deps = {
    db,
    keyring,
    now,
    egress: async () => {
      throw new Error("a lookup makes no web request");
    },
    databases: () => asked,
    ...(attributes ? { endUser: { attributes } as never } : {}),
  };
  const run = (input: Record<string, unknown>, context = ctx) =>
    connectorPort(deps, context).run({
      tool,
      input: input as never,
      idempotencyKey: "thread:1",
      signal: new AbortController().signal,
    });
  const status = () => db.withWorkspace(ws, (tx) => getIntegration(tx, connection.id)).then((c) => c.status);
  return { run, asked, ctx, status };
}

test("fills the customer's own value itself and the rest from the model", async () => {
  const t = await setup({ phone: "٠١٠١٢٣" });
  await expect(t.run({ order_id: "١٢", phone: "0999" })).resolves.toEqual({ found: 1, rows: [{ city: "القاهرة" }] });
  const [server, ask] = t.asked.mock.calls[0] ?? [];
  expect(server).toMatchObject({ engine: "postgres", host: "db.example.com", password: PASSWORD });
  expect(ask).toMatchObject({ query: { values: { phone: "010123", order_id: 12 } }, maxRows: 3 });
});

test("a customer we do not know never reaches the database", async () => {
  const t = await setup(undefined);
  await expect(t.run({ order_id: 1, phone: "0999" })).rejects.toMatchObject({
    code: "database_customer_value_missing",
  });
  expect(t.asked).not.toHaveBeenCalled();
});

test("another workspace cannot use the connection", async () => {
  const t = await setup({ phone: "010" });
  const other = await workspace();
  await expect(t.run({ order_id: 1 }, { ...t.ctx, workspaceId: other.ws })).rejects.toMatchObject({
    code: "not_found",
  });
  expect(t.asked).not.toHaveBeenCalled();
});

test("the model gets a code, not the database's own words, and a refused sign-in marks the connection", async () => {
  const failing = await setup({ phone: "010" }, async () => {
    throw new AppError("database_query_failed", {}, { detail: 'relation "orders" does not exist' });
  });
  const error = await failing.run({ order_id: 1 }).catch((e: unknown) => e);
  expect(error).toMatchObject({ code: "database_query_failed" });
  expect((error as AppError).detail).toBeUndefined();
  expect(await failing.status()).toBe("connected");

  const refused = await setup({ phone: "010" }, async () => {
    throw new AppError("database_login_rejected");
  });
  await expect(refused.run({ order_id: 1 })).rejects.toMatchObject({ code: "database_login_rejected" });
  expect(await refused.status()).toBe("expired");
});
