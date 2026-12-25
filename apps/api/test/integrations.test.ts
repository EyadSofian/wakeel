import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { HttpRequest } from "@wakeel/connectors";
import { IntegrationConnection, IntegrationList } from "@wakeel/contracts";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-120 §1, §1a: connecting checks the details with the provider through the network port (egress
 * in production), saves only what it accepted, never answers with a credential, and keeps every
 * connection inside its workspace.
 */
const KEY = "odoo-key-canary-91b3";
const sent: HttpRequest[] = [];
let accept = true;
let acceptOAuth = true;
let acceptRevocation = true;
const refreshToken = "zoho-refresh-canary";
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ format: "pem", type: "pkcs8" })
  .toString();
const googleCredential = {
  provider: "google_sheets",
  name: "Learning sheets",
  serviceAccountJson: JSON.stringify({
    type: "service_account",
    client_email: "fixture@example.iam.gserviceaccount.com",
    private_key_id: "fixture-sheets",
    private_key: privateKey,
  }),
};
const zohoCredential = {
  provider: "zoho_crm",
  name: "Sales CRM",
  dataCentre: "eu",
  clientId: "test-client",
  clientSecret: "test-client-secret",
  refreshToken,
};

let stack: Stack;
beforeAll(async () => {
  stack = await startStack({
    integrationsHttp: () => async (r) => {
      sent.push(r);
      if (r.url.endsWith("/oauth/v2/revoke/token")) {
        return { status: acceptRevocation ? 200 : 503, headers: {}, text: "{}" };
      }
      if (r.url.endsWith("/token")) {
        return {
          status: acceptOAuth ? 200 : 400,
          headers: {},
          text: JSON.stringify(
            acceptOAuth
              ? {
                  access_token: "temporary-canary",
                  expires_in: 3600,
                  token_type: "Bearer",
                  api_domain: "https://www.zohoapis.eu",
                }
              : { error: refreshToken },
          ),
        };
      }
      const body = { jsonrpc: "2.0", id: 1, result: accept ? 5 : false };
      return { status: 200, headers: {}, text: JSON.stringify(body) };
    },
  });
});
afterAll(async () => {
  await stack?.stop();
});

const slug = () => `i-${randomBytes(4).toString("hex")}`;
const su = (q: string, params: unknown[] = []) => superuserQuery(stack.pg.urls, q, params);

async function team() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Int", slug: slug() })).json().id as string;
  const join = async (role: "builder" | "viewer" | "agent"): Promise<Browser> => {
    const member = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: member.email, role });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await member.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    return member;
  };
  return {
    owner,
    ws,
    builder: await join("builder"),
    viewer: await join("viewer"),
    base: `/v1/workspaces/${ws}/integrations`,
  };
}

const odoo = (over: Record<string, unknown> = {}) => ({
  provider: "odoo",
  name: "ERP",
  url: "https://erp.example.test/",
  database: "prod",
  login: "bot@example.test",
  apiKey: KEY,
  ...over,
});

test("every successful operation in the integrations API conforms to OpenAPI", async () => {
  const document = parse(
    readFileSync(new URL("../../../docs/04-contracts/integrations-api.openapi.yaml", import.meta.url), "utf8"),
  ) as { paths: Record<string, Record<string, { responses?: Record<string, unknown> }>> };
  const t = await team();
  let id: string | undefined;
  const methods = ["POST", "GET", "PATCH", "DELETE"] as const;
  for (const [path, item] of Object.entries(document.paths)) {
    // These two answer for a database only; `database-connections.test.ts` checks them.
    if (/\/(tables|query)$/.test(path)) continue;
    for (const method of methods) {
      const operation = item[method.toLowerCase()];
      if (operation?.responses === undefined) continue;
      // Check the connection before removing it, using the paths and success statuses in the spec.
      const actualPath = path.replace("{workspaceId}", t.ws).replace("{integrationId}", id ?? "");
      const body = method === "PATCH" ? { name: "ERP updated" } : method === "POST" && !id ? odoo() : undefined;
      if (method === "DELETE") continue;
      const response =
        method === "GET"
          ? await t.builder.get(actualPath)
          : await t.builder.send(method, actualPath, body, method === "PATCH" ? { "if-match": '"0"' } : {});
      expect(operation.responses).toHaveProperty(String(response.statusCode));
      if (response.statusCode === 201) id = IntegrationConnection.parse(response.json()).id;
      else if (actualPath === t.base) IntegrationList.parse(response.json());
      else IntegrationConnection.parse(response.json());
    }
  }
  const entryPath = Object.keys(document.paths).find((path) => path.endsWith("/{integrationId}"));
  expect(entryPath).toBeDefined();
  const removed = await t.builder.send("DELETE", `${t.base}/${id}`);
  expect(document.paths[entryPath ?? ""]?.["delete"]?.responses).toHaveProperty(String(removed.statusCode));
  expect(removed.body).toBe("");
});

describe("OAuth-backed connection verification", () => {
  test.each([
    [googleCredential, { accountEmail: "fixture@example.iam.gserviceaccount.com" }],
    [zohoCredential, { dataCentre: "eu" }],
  ] as const)("checks and isolates the connection for $provider", async (credentials, settings) => {
    acceptOAuth = true;
    const owner = await team();
    const other = await team();
    const created = await owner.builder.send("POST", owner.base, credentials);
    expect(created.statusCode).toBe(201);
    const connection = IntegrationConnection.parse(created.json());
    expect(connection.settings).toEqual(settings);
    expect(created.body).not.toMatch(/PRIVATE KEY|temporary-canary|zoho-refresh-canary|test-client-secret/);
    const path = `${owner.base}/${connection.id}`;
    const otherPath = `${other.base}/${connection.id}`;
    expect((await other.owner.send("POST", `${otherPath}/check`, {})).statusCode).toBe(404);
    acceptOAuth = false;
    const rejected = await owner.builder.send("POST", `${path}/check`, {});
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json()).toMatchObject({ status: "expired" });
    expect(rejected.body).not.toContain(refreshToken);
    acceptOAuth = true;
    const restored = await owner.builder.send("POST", `${path}/check`, {});
    expect(restored.json()).toMatchObject({ status: "connected" });
    expect(restored.body).not.toContain("temporary-canary");
  });

  test("retains the Zoho connection to retry when revocation is unavailable", async () => {
    acceptOAuth = true;
    const owner = await team();
    const created = await owner.builder.send("POST", owner.base, zohoCredential);
    expect(created.statusCode).toBe(201);
    const path = `${owner.base}/${created.json().id}`;
    acceptRevocation = false;
    expect((await owner.builder.send("DELETE", path)).statusCode).toBe(502);
    expect((await owner.builder.get(path)).statusCode).toBe(200);
    acceptRevocation = true;
    expect((await owner.builder.send("DELETE", path)).statusCode).toBe(204);
    expect(sent.at(-1)?.url).toBe("https://accounts.zoho.eu/oauth/v2/revoke/token");
    expect((await owner.builder.get(path)).statusCode).toBe(404);
  });
});

describe("integration connections", () => {
  test("a builder connects Odoo after Odoo accepts; no answer or audit row carries the key", async () => {
    accept = true;
    const t = await team();
    const res = await t.builder.send("POST", t.base, odoo());
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({
      provider: "odoo",
      name: "ERP",
      status: "connected",
      settings: { url: "https://erp.example.test", database: "prod", login: "bot@example.test" },
    });
    expect(res.body).not.toContain(KEY);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(sent.at(-1)?.url).toBe("https://erp.example.test/jsonrpc");
    expect((await t.builder.get(t.base)).body).not.toContain(KEY);

    const auditRows = (await su("select * from audit_log where workspace_id = $1 and action like 'integration.%'", [
      t.ws,
    ])) as { action: string }[];
    expect(auditRows.map((r) => r.action)).toEqual(["integration.connected"]);
    expect(JSON.stringify(auditRows)).not.toContain(KEY);
  });

  test("management mutations record audit actions without copying credentials", async () => {
    const t = await team();
    const created = await t.builder.send("POST", t.base, odoo());
    const url = `${t.base}/${created.json().id}`;
    expect((await t.builder.send("PATCH", url, { name: "Renamed" }, { "if-match": '"0"' })).statusCode).toBe(200);
    const replacement = "fixture-replacement-key";
    const updated = await t.builder.send(
      "PATCH",
      url,
      { credentials: odoo({ apiKey: replacement }) },
      { "if-match": '"1"' },
    );
    expect(updated.statusCode).toBe(200);
    expect(updated.body).not.toContain(replacement);
    expect((await t.builder.send("DELETE", url)).statusCode).toBe(204);
    const rows = (await su(
      "select action, meta from audit_log where workspace_id = $1 and action like 'integration.%'",
      [t.ws],
    )) as { action: string }[];
    expect(rows.map((row) => row.action).sort()).toEqual([
      "integration.connected",
      "integration.credentials_replaced",
      "integration.disconnected",
      "integration.renamed",
    ]);
    expect(JSON.stringify(rows)).not.toContain(KEY);
    expect(JSON.stringify(rows)).not.toContain(replacement);
  });

  test("details the provider refuses are not saved, and the problem says why", async () => {
    accept = false;
    const t = await team();
    const res = await t.builder.send("POST", t.base, odoo());
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      code: "integration_credentials_rejected",
      title: "Odoo did not accept these details",
    });
    expect(res.body).not.toContain(KEY);
    expect((await t.builder.get(t.base)).json().data).toHaveLength(0);
    accept = true;
  });

  test("a viewer can neither see nor connect; edits need the current revision", async () => {
    accept = true;
    const t = await team();
    expect((await t.viewer.get(t.base)).statusCode).toBe(403);
    expect((await t.viewer.send("POST", t.base, odoo())).statusCode).toBe(403);
    const created = (await t.builder.send("POST", t.base, odoo())).json();
    const renamed = await t.builder.send("PATCH", `${t.base}/${created.id}`, { name: "Odoo" }, { "if-match": '"0"' });
    expect(renamed.json()).toMatchObject({ name: "Odoo", revision: 1 });
    const stale = await t.builder.send("PATCH", `${t.base}/${created.id}`, { name: "Again" }, { "if-match": '"0"' });
    expect(stale.statusCode).toBe(409);
    // Replacing the credentials with another provider's is refused.
    const wrong = await t.builder.send(
      "PATCH",
      `${t.base}/${created.id}`,
      {
        credentials: {
          provider: "zoho_crm",
          name: "Z",
          dataCentre: "eu",
          clientId: "a",
          clientSecret: "b",
          refreshToken: "c",
        },
      },
      { "if-match": '"1"' },
    );
    expect(wrong.statusCode).toBe(400);
  });

  test("check again records the outcome; disconnect removes it", async () => {
    accept = true;
    const t = await team();
    const created = (await t.builder.send("POST", t.base, odoo())).json();
    accept = false;
    const checked = await t.builder.send("POST", `${t.base}/${created.id}/check`, {});
    expect(checked.json()).toMatchObject({ status: "expired", statusDetail: "The login or the API key is wrong." });
    accept = true;
    expect((await t.builder.send("POST", `${t.base}/${created.id}/check`, {})).json()).toMatchObject({
      status: "connected",
    });
    expect((await t.builder.send("DELETE", `${t.base}/${created.id}`)).statusCode).toBe(204);
    expect((await t.builder.get(`${t.base}/${created.id}`)).statusCode).toBe(404);
  });

  test("lists connections in stable pages without repeating an edited entry", async () => {
    const t = await team();
    const first = await t.builder.send("POST", t.base, odoo({ name: "First" }));
    const second = await t.builder.send("POST", t.base, odoo({ name: "Second" }));
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const page = (await t.builder.get(`${t.base}?limit=1`)).json();
    expect(page.data).toHaveLength(1);
    const [entry] = page.data;
    expect(page.nextCursor).toBe(entry.id);
    const rename = await t.builder.send("PATCH", `${t.base}/${entry.id}`, { name: "Renamed" }, { "if-match": '"0"' });
    expect(rename.statusCode).toBe(200);
    const more = (await t.builder.get(`${t.base}?limit=1&cursor=${page.nextCursor}`)).json();
    expect(more.data).toHaveLength(1);
    expect(more.data[0].id).not.toBe(entry.id);
    expect(more.nextCursor).toBeNull();
  });

  test("another workspace cannot see, check, rename or delete it", async () => {
    accept = true;
    const a = await team();
    const b = await team();
    const created = (await a.builder.send("POST", a.base, odoo())).json();
    const other = `${b.base}/${created.id}`;
    expect((await b.owner.get(b.base)).json().data).toHaveLength(0);
    expect((await b.owner.get(other)).statusCode).toBe(404);
    expect((await b.owner.send("POST", `${other}/check`, {})).statusCode).toBe(404);
    expect((await b.owner.send("PATCH", other, { name: "Mine" }, { "if-match": '"0"' })).statusCode).toBe(404);
    expect((await b.owner.send("DELETE", other)).statusCode).toBe(404);
    expect((await a.builder.get(`${a.base}/${created.id}`)).statusCode).toBe(200);
  });
});
