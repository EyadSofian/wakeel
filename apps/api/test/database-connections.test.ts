import type { DatabaseAsk, DatabaseServer } from "@wakeel/connectors";
import { AppError, DatabaseRows, DatabaseTables, IntegrationConnection } from "@wakeel/contracts";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/** ADR-137 §1, §4, §5: connecting a customer's database, looking around in it and using it as knowledge. */
const PASSWORD = "db-password-canary-31";
const unused = async () => {
  throw new Error("this test searches nothing");
};
let asked: { workspaceId: string; server: DatabaseServer; ask?: DatabaseAsk }[] = [];
let answer: () => DatabaseRows;
let stack: Stack;

beforeAll(async () => {
  stack = await startStack({
    integrationsHttp: () => async () => {
      throw new Error("a database is not reached over the web");
    },
    integrationsDatabase: (workspaceId) => async (server, ask) => {
      asked.push({ workspaceId, server, ...(ask ? { ask } : {}) });
      return answer();
    },
    knowledge: {
      enqueueSync: async () => undefined,
      llm: { embed: unused, rerank: unused },
    },
  });
}, 180_000);
afterAll(() => stack?.stop());
beforeEach(() => {
  asked = [];
  answer = () => ({ columns: [], rows: [], more: false });
});

const connection = {
  provider: "database",
  name: "المتجر",
  engine: "postgres",
  host: "db.example.com",
  port: 5432,
  database: "shop",
  username: "reader",
  password: PASSWORD,
};

let n = 0;
async function team() {
  const owner = await signUp(stack.app, `database-owner-${++n}@example.test`);
  const created = await owner.send("POST", "/v1/workspaces", { name: "Shop", slug: `database-${n}` });
  const ws = (created.json() as { id: string }).id;
  return { owner, ws, base: `/v1/workspaces/${ws}/integrations` };
}
async function connected() {
  const t = await team();
  const res = await t.owner.send("POST", t.base, connection);
  expect(res.statusCode, res.body).toBe(201);
  asked = [];
  return { ...t, id: IntegrationConnection.parse(res.json()).id };
}
const code = (res: { json(): unknown }) => (res.json() as { code: string }).code;

test("connecting signs in first, and the password never comes back or lies in the open", async () => {
  const t = await team();
  const res = await t.owner.send("POST", t.base, connection);
  expect(res.statusCode, res.body).toBe(201);
  expect(res.body).not.toContain(PASSWORD);
  expect(res.json()).toMatchObject({ provider: "database", settings: { engine: "postgres", host: "db.example.com" } });
  expect(asked).toEqual([{ workspaceId: t.ws, server: expect.objectContaining({ password: PASSWORD }) }]);
  const stored = await superuserQuery(
    stack.pg.urls,
    "select row_to_json(c)::text as row from integration_connections c where workspace_id = $1",
    [t.ws],
  );
  expect(JSON.stringify(stored)).not.toContain(PASSWORD);

  answer = () => {
    throw new AppError("database_login_rejected");
  };
  const refused = await t.owner.send("POST", t.base, { ...connection, name: "Second" });
  expect(code(refused)).toBe("integration_credentials_rejected");
  expect(refused.body).not.toContain(PASSWORD);
});

test("lists tables with their columns", async () => {
  const t = await connected();
  answer = () => ({
    columns: ["t", "c", "d"],
    rows: [
      ["orders", "id", "integer"],
      ["orders", "city", "text"],
      ["clients", "id", null],
    ],
    more: false,
  });
  const res = await t.owner.get(`${t.base}/${t.id}/tables`);
  expect(DatabaseTables.parse(res.json())).toEqual({
    tables: [
      {
        name: "orders",
        columns: [
          { name: "id", type: "integer" },
          { name: "city", type: "text" },
        ],
      },
      { name: "clients", columns: [{ name: "id", type: "" }] },
    ],
    more: false,
  });
});

test("tries a query with sample values, five rows at most, and passes on what the database said", async () => {
  const t = await connected();
  const url = `${t.base}/${t.id}/query`;
  answer = () => ({ columns: ["city"], rows: [["القاهرة"]], more: true });
  const body = {
    query: "select city from orders where phone = :phone",
    parameters: [{ name: "phone", endUser: "phone" }],
    values: { phone: "٠١٠" },
  };
  const res = await t.owner.send("POST", url, body);
  expect(DatabaseRows.parse(res.json())).toEqual(answer());
  expect(asked[0]?.ask).toMatchObject({ query: { values: { phone: "010" } }, maxRows: 5 });

  asked = [];
  expect(code(await t.owner.send("POST", url, { ...body, query: "delete from orders" }))).toBe(
    "database_query_refused",
  );
  expect(code(await t.owner.send("POST", url, { ...body, values: {} }))).toBe("validation_failed");
  expect(asked).toEqual([]);

  answer = () => {
    throw new AppError("database_query_failed", {}, { detail: "no such column: town" });
  };
  expect((await t.owner.send("POST", url, body)).json()).toMatchObject({
    code: "database_query_failed",
    detail: "no such column: town",
  });
});

test("another workspace cannot look into the database, or build knowledge from it", async () => {
  const mine = await connected();
  const other = await team();
  for (const res of [
    await other.owner.get(`${other.base}/${mine.id}/tables`),
    await other.owner.send("POST", `${other.base}/${mine.id}/query`, { query: "select 1" }),
    await other.owner.get(`${mine.base}/${mine.id}/tables`),
  ])
    expect(res.statusCode).toBe(404);
  expect(asked).toEqual([]);

  const kb = await knowledgeBase(other.owner, other.ws);
  const theirs = await other.owner.send("POST", `${kb}/sources`, {
    source: { ...source, connectionId: mine.id },
    schedule: "1 day",
  });
  expect(theirs.statusCode).toBe(404);
});

const source = {
  kind: "database",
  name: "المنتجات",
  query: "select id, title, body from products",
  keyColumn: "id",
  titleColumn: "title",
};
async function knowledgeBase(owner: Browser, ws: string) {
  const bot = await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "Support", slug: "support" });
  const root = `/v1/workspaces/${ws}/bots/${(bot.json() as { id: string }).id}/knowledge-bases`;
  const kb = await owner.send("POST", root, { name: "Shop", embeddingModel: "openai:text-embedding-3-large" });
  expect(kb.statusCode, kb.body).toBe(201);
  return `${root}/${(kb.json() as { id: string }).id}`;
}

test("a query becomes a scheduled source of knowledge, if it can run without anyone to fill it", async () => {
  const t = await connected();
  const kb = await knowledgeBase(t.owner, t.ws);
  const add = (change: object) =>
    t.owner.send("POST", `${kb}/sources`, { source: { ...source, connectionId: t.id, ...change }, schedule: "1 day" });
  const ok = await add({});
  expect(ok.statusCode, ok.body).toBe(201);
  expect(ok.json()).toMatchObject({ kind: "database", label: "المنتجات" });
  expect(code(await add({ query: "select * from products where id = :id" }))).toBe("database_query_refused");
  expect(code(await add({ query: "drop table products" }))).toBe("database_query_refused");
});

test("the list says which address a firewall must allow", async () => {
  const t = await team();
  expect((await t.owner.get(t.base)).json()).toEqual({ data: [], nextCursor: null, outboundAddress: "203.0.113.10" });
});
