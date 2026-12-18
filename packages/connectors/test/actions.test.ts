import { describe, expect, test, vi } from "vitest";
import { columnLetter, prepareConnectorAction, rangeStart } from "../src/actions";
import type { HttpRequest } from "../src/http";

const sheet = {
  connector: "google_sheets" as const,
  action: "append_row",
  fixed: { spreadsheetId: "fixture_sheet", range: "Sales!A:B" },
};
const secrets = {
  accessToken: "fixture-secret",
  apiOrigin: "https://sheets.googleapis.com",
};

test("keeps a Sheets write pinned to the builder's spreadsheet and passes literal cell values", async () => {
  const http = vi.fn(async (_request: HttpRequest) => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ updates: { updatedRange: "Sales!A2:B2", updatedRows: 1 } }),
  }));
  const action = prepareConnectorAction(sheet, { values: ["=SUM(1,2)", "اختبار"] });
  expect(action.writes).toBe(true);
  await expect(action.send(http, secrets)).resolves.toEqual({ range: "Sales!A2:B2", rows: 1 });
  expect(http.mock.calls[0]?.[0]?.url).toBe(
    "https://sheets.googleapis.com/v4/spreadsheets/fixture_sheet/values/Sales!A%3AB:append?valueInputOption=RAW",
  );
  expect(JSON.parse(http.mock.calls[0]?.[0]?.body ?? "")).toEqual({ values: [["=SUM(1,2)", "اختبار"]] });
});

test("rejects inputs that try to replace pinned targets or add an unlisted action", () => {
  expect(() => prepareConnectorAction(sheet, { values: ["test"], spreadsheetId: "other" })).toThrow();
  expect(() => prepareConnectorAction({ ...sheet, action: "delete_sheet" }, {})).toThrow();
});

test("does not expose credentials echoed in read values", async () => {
  const http = async () => ({
    status: 200,
    headers: {},
    text: String.raw`{"values":[["\u0066ixture-secret","my-private-key"]]}`,
  });
  const action = prepareConnectorAction({ ...sheet, action: "read_range" }, {});
  expect(action.writes).toBe(false);
  await expect(action.send(http, { ...secrets, redact: ["my-private-key"] })).resolves.toEqual({
    values: [["[redacted]", "[redacted]"]],
  });
});

test("Zoho reads and updates only the record pinned by the builder", async () => {
  const spec = { connector: "zoho_crm" as const, action: "get_record", fixed: { module: "Leads", recordId: "12001" } };
  const region = { ...secrets, apiOrigin: "https://sandbox.zohoapis.eu" };
  const read = vi.fn(async (_request: HttpRequest) => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ data: [{ id: "12001", Description: "قبل التحديث", Email: "private@example.test" }] }),
  }));
  await expect(prepareConnectorAction(spec, {}).send(read, region)).resolves.toEqual({
    data: [{ id: "12001", Description: "قبل التحديث" }],
  });
  expect(read.mock.calls[0]?.[0]).toMatchObject({
    url: "https://sandbox.zohoapis.eu/crm/v8/Leads/12001?fields=Full_Name%2CDeal_Name%2CAccount_Name%2CDescription",
    headers: { authorization: "Zoho-oauthtoken fixture-secret" },
  });
  const put = vi.fn(async (_request: HttpRequest) => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ data: [{ status: "success", details: { id: "12001" } }] }),
  }));
  const action = prepareConnectorAction(
    { ...spec, action: "update_record" },
    { values: { Description: "بعد التحديث" } },
  );
  expect(action.writes).toBe(true);
  await expect(action.send(put, region)).resolves.toEqual({ id: "12001" });
  expect(put.mock.calls[0]?.[0]?.method).toBe("PUT");
  expect(JSON.parse(put.mock.calls[0]?.[0]?.body ?? "")).toMatchObject({
    data: [{ id: "12001", Description: "بعد التحديث" }],
  });
});

test("rejects a failed or malformed provider response instead of replaying it as success", async () => {
  const action = prepareConnectorAction(sheet, { values: ["test"] });
  for (const response of [
    { status: 429, text: "{}" },
    { status: 200, text: '{"updates":false}' },
  ]) {
    await expect(action.send(async () => ({ ...response, headers: {} }), secrets)).rejects.toMatchObject({
      code: "connector_request_failed",
    });
  }
});

const odooSession = {
  accessToken: "fixture-odoo-key",
  apiOrigin: "https://erp.example.test",
  odoo: { database: "fixture", uid: 7 },
};
const rpc = (result: unknown) =>
  vi.fn(async (_request: HttpRequest) => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ jsonrpc: "2.0", id: 1, result }),
  }));

test("Odoo search reads only the pinned model and fields, with the query as data", async () => {
  const http = rpc([
    { id: 4, name: "دورة الذكاء الاصطناعي", list_price: 4500, categ_id: [3, "Courses"], secret_note: "x" },
  ]);
  const action = prepareConnectorAction(
    {
      connector: "odoo",
      action: "search_records",
      fixed: {
        model: "product.template",
        fields: ["name", "list_price", "categ_id"],
        searchFields: ["name", "default_code"],
      },
    },
    { query: "الذكاء" },
  );
  expect(action.writes).toBe(false);
  await expect(action.send(http, odooSession)).resolves.toEqual({
    records: [{ id: 4, name: "دورة الذكاء الاصطناعي", list_price: 4500, categ_id: "Courses" }],
    count: 1,
  });
  const body = JSON.parse(http.mock.calls[0]?.[0]?.body ?? "");
  expect(http.mock.calls[0]?.[0]?.url).toBe("https://erp.example.test/jsonrpc");
  expect(body.params.args).toEqual([
    "fixture",
    7,
    "fixture-odoo-key",
    "product.template",
    "search_read",
    [["|", ["name", "ilike", "الذكاء"], ["default_code", "ilike", "الذكاء"]]],
    { fields: ["name", "list_price", "categ_id"], limit: 5 },
  ]);
});

test("Odoo writes accept only the builder's writable fields and hide Odoo's error text", async () => {
  const spec = {
    connector: "odoo" as const,
    action: "create_record",
    fixed: { model: "crm.lead", writableFields: ["name", "phone"] },
  };
  expect(() => prepareConnectorAction(spec, { name: "x", user_id: 1 })).toThrow();
  const action = prepareConnectorAction(spec, { name: "عميل جديد", phone: "+201000000000" });
  expect(action.writes).toBe(true);
  await expect(action.send(rpc(42), odooSession)).resolves.toEqual({ id: 42 });
  const refused = async () => ({
    status: 200,
    headers: {},
    text: JSON.stringify({
      jsonrpc: "2.0",
      error: { message: "fixture-odoo-key bad", data: { name: "odoo.exceptions.AccessError" } },
    }),
  });
  await expect(action.send(refused, odooSession)).rejects.toMatchObject({
    code: "connector_request_failed",
    detail: "Odoo refused the call with odoo.exceptions.AccessError.",
  });
  const update = prepareConnectorAction({ ...spec, action: "update_record" }, { id: 42, values: { phone: "1" } });
  await expect(update.send(rpc(true), odooSession)).resolves.toEqual({ id: 42, updated: true });
});

test("Sheets find and update rows by the pinned column", async () => {
  const table = {
    values: [
      ["Name", "Phone", "Status"],
      ["Mona", "0100", "new"],
      ["Ali", "0111", "new"],
    ],
  };
  const fixed = { spreadsheetId: "fixture_sheet", range: "Leads!A:C", matchColumn: "phone" };
  const read = async () => ({ status: 200, headers: {}, text: JSON.stringify(table) });
  const find = prepareConnectorAction({ connector: "google_sheets", action: "find_rows", fixed }, { value: "0111" });
  await expect(find.send(read, secrets)).resolves.toEqual({
    rows: [{ Name: "Ali", Phone: "0111", Status: "new" }],
    count: 1,
  });
  const http = vi.fn(async (request: HttpRequest) =>
    request.method === "GET"
      ? { status: 200, headers: {}, text: JSON.stringify(table) }
      : { status: 200, headers: {}, text: JSON.stringify({ updatedRange: "Leads!A3:C3", updatedRows: 1 }) },
  );
  const update = prepareConnectorAction(
    { connector: "google_sheets", action: "update_row", fixed: { ...fixed, columns: ["Status"] } },
    { match: "0111", values: { Status: "won" } },
  );
  await expect(update.send(http, secrets)).resolves.toEqual({ updated: true, range: "Leads!A3:C3" });
  expect(http.mock.calls[1]?.[0]?.url).toContain("/values/Leads!A3%3AC3?valueInputOption=RAW");
  expect(JSON.parse(http.mock.calls[1]?.[0]?.body ?? "").values).toEqual([["Ali", "0111", "won"]]);
});

test("Zoho search treats no content as no records, and notes go to the given record", async () => {
  const search = prepareConnectorAction(
    { connector: "zoho_crm", action: "search_records", fixed: { module: "Contacts", fields: ["Full_Name", "Email"] } },
    { query: "منى" },
  );
  await expect(search.send(async () => ({ status: 204, headers: {}, text: "" }), secrets)).resolves.toEqual({
    records: [],
    count: 0,
  });
  const post = vi.fn(async (_request: HttpRequest) => ({
    status: 201,
    headers: {},
    text: JSON.stringify({ data: [{ status: "success", details: { id: "900" } }] }),
  }));
  const note = prepareConnectorAction(
    { connector: "zoho_crm", action: "add_note", fixed: { module: "Contacts" } },
    { recordId: "12001", content: "طلبت عرض سعر" },
  );
  await expect(note.send(post, { ...secrets, apiOrigin: "https://www.zohoapis.com" })).resolves.toEqual({ id: "900" });
  expect(post.mock.calls[0]?.[0]?.url).toBe("https://www.zohoapis.com/crm/v8/Contacts/12001/Notes");
});

describe("edge cases", () => {
  const reply = (status: number, payload: unknown) => async () => ({
    status,
    headers: {},
    text: typeof payload === "string" ? payload : JSON.stringify(payload),
  });

  test("A1 helpers find where a pinned range starts", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(26)).toBe("AA");
    expect(rangeStart("Leads!B2:F")).toEqual({ sheet: "Leads", col: 1, row: 2 });
    expect(rangeStart("A:C")).toEqual({ sheet: null, col: 0, row: 1 });
    expect(() => rangeStart("Leads!:")).toThrow();
  });

  test("Odoo get returns found false, turns links and lists into text, and refuses bad shapes", async () => {
    const spec = {
      connector: "odoo" as const,
      action: "get_record",
      fixed: { model: "res.partner", fields: ["name", "tag_ids", "parent_id", "active", "country", "note"] },
    };
    const get = prepareConnectorAction(spec, { id: 9 });
    await expect(get.send(rpc([]), odooSession)).resolves.toEqual({ found: false });
    await expect(
      get.send(
        rpc([
          {
            id: 9,
            name: "Mona",
            tag_ids: [1, 2],
            parent_id: false,
            active: true,
            country: { name: "Egypt" },
            note: null,
          },
        ]),
        odooSession,
      ),
    ).resolves.toEqual({
      found: true,
      record: { id: 9, name: "Mona", tag_ids: "1, 2", parent_id: false, active: true, country: "Egypt", note: null },
    });
    await expect(get.send(rpc("nope"), odooSession)).rejects.toMatchObject({ code: "connector_request_failed" });
    await expect(get.send(reply(500, "oops"), odooSession)).rejects.toMatchObject({ code: "connector_request_failed" });
    await expect(get.send(reply(200, "[]"), odooSession)).rejects.toMatchObject({ code: "connector_request_failed" });
    await expect(get.send(rpc([]), { ...odooSession, odoo: undefined } as never)).rejects.toMatchObject({
      code: "connector_request_failed",
    });
    expect(() => prepareConnectorAction(spec, { id: "9" })).toThrow();
  });

  test("Odoo error without a name is reported generically", async () => {
    const search = prepareConnectorAction(
      {
        connector: "odoo",
        action: "search_records",
        fixed: { model: "res.partner", fields: ["name"], searchFields: ["name"] },
      },
      { query: "x" },
    );
    await expect(
      search.send(reply(200, { jsonrpc: "2.0", error: { message: "x" } }), odooSession),
    ).rejects.toMatchObject({
      detail: "Odoo refused the call with an error.",
    });
  });

  test("Sheets append by named columns fills missing cells, and unknown columns fail", async () => {
    const http = vi.fn(async (_request: HttpRequest) => ({
      status: 200,
      headers: {},
      text: JSON.stringify({ updates: { updatedRange: "Leads!A5:C5", updatedRows: 1 } }),
    }));
    const append = prepareConnectorAction(
      {
        connector: "google_sheets",
        action: "append_row",
        fixed: { ...sheet.fixed, columns: ["Name", "Phone", "Note"] },
      },
      { Name: "منى", Phone: "0100" },
    );
    await append.send(http, secrets);
    expect(JSON.parse(http.mock.calls[0]?.[0]?.body ?? "").values).toEqual([["منى", "0100", ""]]);
    const find = prepareConnectorAction(
      { connector: "google_sheets", action: "find_rows", fixed: { ...sheet.fixed, matchColumn: "Missing" } },
      { value: "x" },
    );
    await expect(find.send(reply(200, { values: [["Name"]] }), secrets)).rejects.toMatchObject({
      detail: "The sheet has no column named Missing.",
    });
    await expect(find.send(reply(200, {}), secrets)).rejects.toMatchObject({ code: "connector_request_failed" });
  });

  test("Sheets update reports a missing row without writing", async () => {
    const http = vi.fn(
      reply(200, {
        values: [
          ["Phone", "Status"],
          ["0100", "new"],
        ],
      }),
    );
    const update = prepareConnectorAction(
      {
        connector: "google_sheets",
        action: "update_row",
        fixed: { spreadsheetId: "fixture_sheet", range: "B3:C", matchColumn: "Phone", columns: ["Status"] },
      },
      { match: "0999", values: { Status: "won" } },
    );
    await expect(update.send(http, secrets)).resolves.toEqual({ updated: false, reason: "No row has that value." });
    expect(http).toHaveBeenCalledTimes(1);
  });

  test("Zoho get, create and update with the record id from the model", async () => {
    const region = { ...secrets, apiOrigin: "https://www.zohoapis.com" };
    const get = prepareConnectorAction(
      { connector: "zoho_crm", action: "get_record", fixed: { module: "Deals", fields: ["Deal_Name"] } },
      { recordId: "55" },
    );
    await expect(get.send(reply(200, { data: [{ id: "55", Deal_Name: "Big" }] }), region)).resolves.toEqual({
      data: [{ id: "55", Deal_Name: "Big" }],
    });
    await expect(get.send(reply(200, { data: [{ id: "66" }] }), region)).rejects.toMatchObject({
      detail: "Zoho answered with another record.",
    });
    await expect(get.send(reply(204, ""), region)).resolves.toEqual({ data: [] });
    const ok = { data: [{ status: "success", details: { id: "55" } }] };
    const create = prepareConnectorAction(
      { connector: "zoho_crm", action: "create_record", fixed: { module: "Leads", writableFields: ["Last_Name"] } },
      { Last_Name: "Ali" },
    );
    await expect(create.send(reply(201, ok), region)).resolves.toEqual({ id: "55" });
    expect(() =>
      prepareConnectorAction(
        {
          ...create,
          connector: "zoho_crm",
          action: "create_record",
          fixed: { module: "Leads", writableFields: ["Last_Name"] },
        },
        {},
      ),
    ).toThrow();
    const update = prepareConnectorAction(
      { connector: "zoho_crm", action: "update_record", fixed: { module: "Leads", writableFields: ["Phone"] } },
      { recordId: "77", values: { Phone: "1" } },
    );
    await expect(update.send(reply(200, ok), region)).rejects.toMatchObject({
      detail: "Zoho answered with another record.",
    });
    await expect(update.send(reply(200, { data: [{ status: "error" }] }), region)).rejects.toMatchObject({
      code: "connector_request_failed",
    });
  });

  test("an unsupported pair is refused before anything is sent", () => {
    expect(() => prepareConnectorAction({ connector: "zoho_crm", action: "find_rows", fixed: {} }, {})).toThrow();
  });
});
