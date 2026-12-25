import { DatabaseConnectionRequest } from "@wakeel/contracts";
import { describe, expect, test, vi } from "vitest";
import {
  checkCredentials,
  databaseServer,
  egressDatabasePort,
  prepareLookup,
  rowsForModel,
  storedRequest,
} from "../src/index";

const PASSWORD = "db-password-canary-5c1";
const request = DatabaseConnectionRequest.parse({
  provider: "database",
  name: "Shop",
  engine: "postgres",
  host: "db.example.com",
  port: 5432,
  database: "shop",
  username: "reader",
  password: PASSWORD,
});
const none = async () => {
  throw new Error("not used here");
};
const problem = (code: string, more: object = {}) => ({
  type: `urn:wakeelk:error:${code}`,
  title: "Title",
  status: 422,
  code,
  fix: "Fix",
  requestId: "req_01jcqz5p6q7r8s9t0v1w2x3y4z",
  ...more,
});
const gateway = (status: number, body: unknown) => {
  const fetchImpl = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }));
  const port = egressDatabasePort({
    egressUrl: "http://egress.internal",
    egressToken: "token",
    workspaceId: "ws_1",
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { port, fetchImpl };
};

describe("the gateway's port", () => {
  test("sends the query and its values apart, and returns the rows", async () => {
    const rows = { columns: ["id"], rows: [[1]], more: false };
    const { port, fetchImpl } = gateway(200, rows);
    const query = { text: "select id from t where a = :a", values: { a: "x" } };
    await expect(port(databaseServer(request), { query, maxRows: 5 })).resolves.toEqual(rows);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe("http://egress.internal/v1/query");
    expect(JSON.parse(String(init?.body))).toMatchObject({ workspaceId: "ws_1", query, maxRows: 5 });
    expect(JSON.parse(String(init?.body)).server).not.toHaveProperty("provider");
  });

  test.each([
    ["database_login_rejected", {}, "database_login_rejected", undefined],
    ["database_query_failed", { detail: "no column x" }, "database_query_failed", "no column x"],
    ["fetch_blocked", {}, "integration_unreachable", /private/],
    ["fetch_failed", { title: "failed: its certificate was not accepted" }, "integration_unreachable", /certificate/],
    ["fetch_failed", {}, "integration_unreachable", /firewall/],
    ["internal_error", {}, "integration_unreachable", /firewall/],
  ])("%s becomes a code the caller can act on", async (code, more, expected, detail) => {
    const { port } = gateway(422, problem(code, more));
    const error = await port(databaseServer(request)).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: expected });
    if (detail) expect((error as { detail?: string }).detail).toMatch(detail);
  });
});

describe("connecting", () => {
  test("seals the password and the certificate, and can sign in again from what was stored", async () => {
    const certificate = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----";
    const { port } = gateway(200, { columns: [], rows: [], more: false });
    const full = { ...request, certificate };
    const checked = await checkCredentials(full, { http: none, mail: none, database: port });
    if (!checked.ok) throw new Error("refused");
    expect(JSON.stringify(checked.settings)).not.toContain(PASSWORD);
    expect(checked.settings).toMatchObject({ engine: "postgres", host: "db.example.com", ownCertificate: true });
    expect(checked.settings).not.toHaveProperty("certificate");
    expect(storedRequest("database", "Shop", checked.settings, checked.secrets)).toEqual(full);
  });

  test("a refused sign-in and an unreachable server are told apart", async () => {
    const check = (code: string) =>
      checkCredentials(request, { http: none, mail: none, database: gateway(422, problem(code)).port });
    await expect(check("database_login_rejected")).resolves.toMatchObject({
      ok: false,
      code: "integration_credentials_rejected",
    });
    await expect(check("fetch_blocked")).resolves.toMatchObject({ ok: false, code: "integration_unreachable" });
  });
});

describe("filling a lookup", () => {
  const lookup = {
    query: "select * from orders where phone = :phone and id = :id",
    parameters: [
      { name: "phone", type: "text" as const, description: "", endUser: "phone" },
      { name: "id", type: "number" as const, description: "" },
    ],
  };

  test("the customer's own value cannot be chosen by the model", () => {
    const prepared = prepareLookup("postgres", lookup, { id: "٧", phone: "0999" }, { phone: "0101" });
    expect(prepared.values).toEqual({ phone: "0101", id: 7 });
  });

  test("a customer without the value stops the lookup", () => {
    expect(() => prepareLookup("postgres", lookup, { id: 7, phone: "0999" }, {})).toThrowError(
      expect.objectContaining({ code: "database_customer_value_missing" }),
    );
    expect(() => prepareLookup("postgres", lookup, { id: 7 }, undefined)).toThrowError(
      expect.objectContaining({ code: "database_customer_value_missing" }),
    );
  });

  test("a value the model got wrong says what is expected", () => {
    expect(() => prepareLookup("postgres", lookup, { id: "seven" }, { phone: "0101" })).toThrowError(
      expect.objectContaining({ code: "validation_failed", detail: "id must be a number." }),
    );
  });

  test("a query that writes, or uses a value nobody set up, is refused", () => {
    const refused = expect.objectContaining({ code: "database_query_refused" });
    expect(() => prepareLookup("postgres", { ...lookup, query: "delete from t" }, {}, {})).toThrowError(refused);
    expect(() => prepareLookup("postgres", { ...lookup, query: "select :other" }, {}, {})).toThrowError(refused);
  });
});

test("rows reach the model as objects, with repeated and unnamed columns kept apart", () => {
  expect(rowsForModel({ columns: ["id", "id", ""], rows: [[1, 2, "x"]], more: true })).toEqual({
    found: 1,
    rows: [{ id: 1, id_2: 2, value: "x" }],
    more: true,
  });
  expect(rowsForModel({ columns: ["id"], rows: [], more: false })).toEqual({ found: 0, rows: [] });
});
