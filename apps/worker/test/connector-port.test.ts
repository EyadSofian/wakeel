import { generateKeyPairSync, randomBytes } from "node:crypto";
import { ConnectorToolSpec, newId } from "@wakeel/contracts";
import { createDatabase, createIntegration, createWorkspace, type Database, type Keyring } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { connectorPort } from "../src/agent/connector-port";
import type { AgentTurnContext, EgressRequest } from "../src/agent/ports";

let started: StartedTestDatabase;
let db: Database;
const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const signingKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({
    type: "pkcs8",
    format: "pem",
  })
  .toString();
const now = () => new Date("2026-12-18T12:00:00Z");
const access = "fixture-access-token";
const signal = new AbortController().signal;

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
  const { workspace } = await createWorkspace(db, {
    name: "Sandbox",
    slug: `connector-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  return { workspaceId: workspace.id, userId };
}

async function setup() {
  const { workspaceId, userId } = await workspace();
  const email = "fixture@test.iam.gserviceaccount.com";
  const connection = await db.withWorkspace(workspaceId, (tx) =>
    createIntegration(tx, keyring, {
      provider: "google_sheets",
      name: "اختبار الحجز",
      settings: { accountEmail: email },
      userId,
      checkedAt: now(),
      secrets: {
        serviceAccountJson: JSON.stringify({
          type: "service_account",
          client_email: email,
          private_key_id: "fixture-id",
          private_key: signingKey,
        }),
      },
    }),
  );
  const ctx: AgentTurnContext = {
    workspaceId,
    botId: newId("bot"),
    conversationId: newId("conv"),
    turnId: newId("turn"),
    epoch: 1,
    mode: "live",
  };
  const spec = (action: "read_range" | "append_row") =>
    ConnectorToolSpec.parse({
      kind: "connector",
      name: action,
      description: "Read or write a synthetic test sheet.",
      connector: "google_sheets",
      action,
      connectionId: connection.id,
      fixed: { spreadsheetId: "fixture_sheet", range: "Test!A:B" },
      input: { type: "object" },
    });
  return { ctx, spec };
}

const body = (payload: unknown) => ({
  status: 200,
  headers: {},
  body: new TextEncoder().encode(JSON.stringify(payload)),
});
const tokenResponse = body({ access_token: access, token_type: "Bearer", expires_in: 3600 });

test("reads through egress with a scoped credential and never returns the access token", async () => {
  const { ctx, spec } = await setup();
  const egress = vi.fn(async (request: EgressRequest) =>
    request.url === "https://oauth2.googleapis.com/token"
      ? tokenResponse
      : body({ values: [[access, signingKey, "صف اختبار"]] }),
  );
  const onConnectorConnection = vi.fn();
  const port = connectorPort({ db, keyring, egress, now, onConnectorConnection }, ctx);
  await expect(
    port.run({ tool: spec("read_range"), input: {}, idempotencyKey: "thread:read", signal }),
  ).resolves.toEqual({ values: [["[redacted]", "[redacted]", "صف اختبار"]] });
  expect(onConnectorConnection).toHaveBeenCalledWith("read_range", "اختبار الحجز");
  expect(egress.mock.calls[1]?.[0]?.headers["authorization"]).toBe(`Bearer ${access}`);
  const other = await workspace();
  await expect(
    connectorPort({ db, keyring, egress, now }, { ...ctx, workspaceId: other.workspaceId }).run({
      tool: spec("read_range"),
      input: {},
      idempotencyKey: "thread:read",
      signal,
    }),
  ).rejects.toMatchObject({ code: "not_found" });
  expect(egress).toHaveBeenCalledTimes(2);
});

test("does not repeat an uncertain append, even if the worker or model supplies a new identity", async () => {
  const { ctx, spec } = await setup();
  let applied = 0;
  const egress = vi.fn(async (request: EgressRequest) => {
    if (request.url === "https://oauth2.googleapis.com/token") return tokenResponse;
    applied++;
    throw new Error("Provider accepted the row, but the response was lost.");
  });
  const deps = { db, keyring, egress, now };
  const args = { tool: spec("append_row"), input: { values: ["صف اختبار"] }, signal };
  await expect(connectorPort(deps, ctx).run({ ...args, idempotencyKey: "thread:first" })).rejects.toMatchObject({
    code: "connector_write_uncertain",
  });
  await expect(
    connectorPort(deps, { ...ctx, turnId: newId("turn") }).run({ ...args, idempotencyKey: "thread:first" }),
  ).rejects.toMatchObject({ code: "connector_write_uncertain" });
  await expect(connectorPort(deps, ctx).run({ ...args, idempotencyKey: "thread:new-id" })).rejects.toMatchObject({
    code: "connector_write_uncertain",
  });
  expect(applied).toBe(1);
  expect(egress).toHaveBeenCalledTimes(2);
});

test("returns a confirmed receipt on a replay and blocks writes from the emulator", async () => {
  const { ctx, spec } = await setup();
  const egress = vi.fn(async (request: EgressRequest) =>
    request.url === "https://oauth2.googleapis.com/token"
      ? tokenResponse
      : body({ updates: { updatedRange: "Test!A2:B2", updatedRows: 1 } }),
  );
  const deps = { db, keyring, egress, now };
  const args = { tool: spec("append_row"), input: { values: ["test", 1] }, idempotencyKey: "thread:write", signal };
  await expect(connectorPort(deps, { ...ctx, mode: "emulator" }).run(args)).rejects.toMatchObject({
    code: "connector_test_write_requires_confirmation",
  });
  expect(egress).not.toHaveBeenCalled();
  await expect(connectorPort(deps, ctx).run(args)).resolves.toEqual({ range: "Test!A2:B2", rows: 1 });
  await expect(connectorPort(deps, { ...ctx, turnId: newId("turn") }).run(args)).resolves.toEqual({
    range: "Test!A2:B2",
    rows: 1,
  });
  expect(egress).toHaveBeenCalledTimes(2);
});

test("runs Odoo with the sealed key and user id through egress and hides the key in results", async () => {
  const { workspaceId, userId } = await workspace();
  const apiKey = "fixture-odoo-api-key";
  const connection = await db.withWorkspace(workspaceId, (tx) =>
    createIntegration(tx, keyring, {
      provider: "odoo",
      name: "أودو الاختبار",
      settings: { url: "https://erp.example.test", database: "fixture", login: "bot@example.test" },
      userId,
      checkedAt: now(),
      secrets: { apiKey, uid: "7" },
    }),
  );
  const egress = vi.fn(async (_request: EgressRequest) =>
    body({ jsonrpc: "2.0", id: 1, result: [{ id: 3, name: `دورة ${apiKey}` }] }),
  );
  const ctx: AgentTurnContext = {
    workspaceId,
    botId: newId("bot"),
    conversationId: newId("conv"),
    turnId: newId("turn"),
    epoch: 1,
    mode: "live",
  };
  const tool = ConnectorToolSpec.parse({
    kind: "connector",
    name: "find_course",
    description: "Find a synthetic course.",
    connector: "odoo",
    action: "search_records",
    connectionId: connection.id,
    fixed: { model: "product.template", fields: ["name"], searchFields: ["name"] },
    input: { type: "object" },
  });
  await expect(
    connectorPort({ db, keyring, egress, now }, ctx).run({
      tool,
      input: { query: "دورة" },
      idempotencyKey: "t:1",
      signal,
    }),
  ).resolves.toEqual({ records: [{ id: 3, name: "دورة [redacted]" }], count: 1 });
  const sent = egress.mock.calls[0]?.[0];
  expect(sent).toMatchObject({ workspaceId, url: "https://erp.example.test/jsonrpc", method: "POST" });
  expect(JSON.parse(String(sent?.body)).params.args.slice(0, 5)).toEqual([
    "fixture",
    7,
    apiKey,
    "product.template",
    "search_read",
  ]);
});
