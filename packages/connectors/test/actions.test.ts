import { expect, test, vi } from "vitest";
import { prepareConnectorAction } from "../src/actions";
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
    url: "https://sandbox.zohoapis.eu/crm/v8/Leads/12001",
    headers: { authorization: "Zoho-oauthtoken fixture-secret" },
  });
  const put = vi.fn(async (_request: HttpRequest) => ({
    status: 200,
    headers: {},
    text: JSON.stringify({ data: [{ status: "success", details: { id: "12001" } }] }),
  }));
  const action = prepareConnectorAction({ ...spec, action: "update_record" }, { description: "بعد التحديث" });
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
