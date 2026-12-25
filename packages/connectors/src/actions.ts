import { AppError, type IntegrationProvider, type Json, parseConnectorFixed } from "@wakeel/contracts";
import { z } from "zod";
import { type HttpPort, type HttpResponse, isRecord, jsonOf } from "./http";

/**
 * Connector actions (ADR-120 §2). The builder's pinned values and the model's input are checked
 * here, before the worker opens a credential or claims a write, so a bad call costs nothing. Every
 * request goes through the HttpPort (egress) and every answer is reduced to plain cells, then
 * stripped of any credential the provider echoed.
 */

export interface ConnectorSession {
  /** The bearer token (Sheets, Zoho) or the API key (Odoo). */
  accessToken: string;
  /** Where the provider's API lives: Google's or Zoho's API host, or the customer's Odoo address. */
  apiOrigin: string;
  /** Odoo only: the database and the user id the key belongs to. */
  odoo?: { database: string; uid: number };
  redact?: readonly string[];
}

export interface PreparedAction {
  writes: boolean;
  send(http: HttpPort, session: ConnectorSession): Promise<Json>;
}

type Cell = string | number | boolean | null;
const cell = z.union([z.string().max(5000), z.number(), z.boolean(), z.null()]);
const rows = z.array(z.array(cell).max(100)).max(1000);
const valuesResponse = z.object({ values: rows.default([]) });
const updateResponse = z.object({ updatedRange: z.string().max(500), updatedRows: z.number().int().nonnegative() });
const appendResponse = z.object({ updates: updateResponse });
const zohoRecordId = z.string().regex(/^\d{1,30}$/);
const zohoWriteResponse = z.object({
  data: z.tuple([z.object({ status: z.literal("success"), details: z.object({ id: zohoRecordId }) })]),
});
const DEFAULT_ZOHO_FIELDS = ["Full_Name", "Deal_Name", "Account_Name", "Description"];

const fail = (detail?: string): AppError =>
  new AppError("connector_request_failed", {}, detail ? { detail } : undefined);

/** A provider value as a cell the model can read: Odoo's `[id, "name"]` links become the name. */
function toCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.slice(0, 5000);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === "number" && typeof value[1] === "string") return value[1];
    return value
      .map((v) => (isRecord(v) ? String(v["name"] ?? v["id"] ?? "") : String(v)))
      .join(", ")
      .slice(0, 5000);
  }
  if (isRecord(value)) return String(value["name"] ?? value["display_name"] ?? value["id"] ?? "").slice(0, 5000);
  return null;
}

/** Keeps only the fields the builder listed, as cells. */
function pick(record: Record<string, unknown>, fields: readonly string[], idKey = "id"): Record<string, Cell> {
  const out: Record<string, Cell> = {};
  if (record[idKey] !== undefined) out[idKey] = toCell(record[idKey]);
  for (const f of fields) if (f in record) out[f] = toCell(record[f]);
  return out;
}

function redactResult(value: Json, secrets: readonly string[]): Json {
  if (typeof value === "string") {
    return secrets.reduce((text, secret) => text.replaceAll(secret, () => "[redacted]"), value);
  }
  if (Array.isArray(value)) return value.map((item) => redactResult(item, secrets));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactResult(item, secrets)]));
}

/** Decodes JSON before masking so escape sequences cannot hide a known credential. */
function finish(result: Json, session: ConnectorSession): Json {
  const secrets = [session.accessToken, ...(session.redact ?? [])].filter(Boolean).sort((a, b) => b.length - a.length);
  return redactResult(result, secrets);
}

function ok(response: HttpResponse): unknown {
  if (response.status === 204) return undefined;
  if (response.status < 200 || response.status >= 300) throw fail(`The provider answered ${response.status}.`);
  return jsonOf(response);
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw fail("The provider's answer was not in the expected shape.");
  return parsed.data;
}

const action = (
  writes: boolean,
  run: (http: HttpPort, session: ConnectorSession) => Promise<Json>,
): PreparedAction => ({
  writes,
  async send(http, session) {
    return finish(await run(http, session), session);
  },
});

// ---------- Odoo (JSON-RPC execute_kw with the customer's API key) ----------

const odooValues = (fields: readonly string[]) =>
  z.strictObject(Object.fromEntries(fields.map((f) => [f, cell.optional()]))).refine((v) => Object.keys(v).length > 0, {
    message: "Give at least one value.",
  });

async function odooCall(
  http: HttpPort,
  session: ConnectorSession,
  model: string,
  method: string,
  args: unknown[],
  kwargs: Record<string, unknown> = {},
): Promise<unknown> {
  if (!session.odoo) throw fail();
  const response = await http({
    url: `${session.apiOrigin}/jsonrpc`,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "call",
      id: 1,
      params: {
        service: "object",
        method: "execute_kw",
        args: [session.odoo.database, session.odoo.uid, session.accessToken, model, method, args, kwargs],
      },
    }),
    timeoutMs: 10_000,
  });
  const body = ok(response);
  if (!isRecord(body)) throw fail("Odoo did not answer as JSON-RPC.");
  if (isRecord(body["error"])) {
    // Odoo's message can echo the request; report only the exception class, which names the cause.
    const data = isRecord(body["error"]["data"]) ? body["error"]["data"] : {};
    const name = typeof data["name"] === "string" && /^[\w.]{1,120}$/.test(data["name"]) ? data["name"] : "an error";
    throw fail(`Odoo refused the call with ${name}.`);
  }
  return body["result"];
}

function odooAction(actionName: string, fixed: Record<string, unknown>, input: unknown): PreparedAction | undefined {
  const model = String(fixed["model"]);
  const fields = (fixed["fields"] as string[] | undefined) ?? [];
  const writable = (fixed["writableFields"] as string[] | undefined) ?? [];
  if (actionName === "search_records") {
    const { query } = z.strictObject({ query: z.string().trim().min(1).max(200) }).parse(input);
    const searchFields = fixed["searchFields"] as string[];
    const terms = searchFields.map((f) => [f, "ilike", query]);
    const domain = [...Array(Math.max(0, terms.length - 1)).fill("|"), ...terms];
    return action(false, async (http, s) => {
      const result = parse(
        z.array(z.record(z.string(), z.unknown())).max(50),
        await odooCall(http, s, model, "search_read", [domain], { fields, limit: fixed["limit"] }),
      );
      return { records: result.map((r) => pick(r, fields)), count: result.length };
    });
  }
  if (actionName === "get_record") {
    const { id } = z.strictObject({ id: z.number().int().positive() }).parse(input);
    return action(false, async (http, s): Promise<Json> => {
      const result = parse(
        z.array(z.record(z.string(), z.unknown())).max(1),
        await odooCall(http, s, model, "read", [[id]], { fields }),
      );
      return result[0] ? { found: true, record: pick(result[0], fields) } : { found: false };
    });
  }
  if (actionName === "create_record") {
    const values = odooValues(writable).parse(input);
    return action(true, async (http, s) => {
      const id = parse(z.number().int().positive(), await odooCall(http, s, model, "create", [values]));
      return { id };
    });
  }
  if (actionName === "update_record") {
    const { id, values } = z
      .strictObject({ id: z.number().int().positive(), values: odooValues(writable) })
      .parse(input);
    return action(true, async (http, s) => {
      parse(z.literal(true), await odooCall(http, s, model, "write", [[id], values]));
      return { id, updated: true };
    });
  }
  return undefined;
}

// ---------- Google Sheets (values API with the service account's token) ----------

/** Column letters for a zero-based index: 0 → A, 26 → AA. */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function columnIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Where a pinned A1 range starts: its sheet, its first column and its first row. */
export function rangeStart(range: string): { sheet: string | null; col: number; row: number } {
  const bang = range.lastIndexOf("!");
  const sheet = bang >= 0 ? range.slice(0, bang) : null;
  const cells = bang >= 0 ? range.slice(bang + 1) : range;
  const m = /^\$?([A-Za-z]{1,3})\$?(\d*)/.exec(cells);
  if (!m?.[1])
    throw new AppError("validation_failed", {}, { detail: "Write the range in A1 form, such as Sheet1!A:F." });
  return { sheet, col: columnIndex(m[1]), row: m[2] ? Number(m[2]) : 1 };
}

const norm = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase();

function headerIndex(header: readonly Cell[], name: string): number {
  const i = header.findIndex((h) => norm(h) === norm(name));
  if (i < 0) throw fail(`The sheet has no column named ${name}.`);
  return i;
}

const sheetRequest = (http: HttpPort, s: ConnectorSession, path: string, method: "GET" | "POST" | "PUT", body?: Json) =>
  http({
    url: `${s.apiOrigin}${path}`,
    method,
    headers: {
      authorization: `Bearer ${s.accessToken}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    timeoutMs: 10_000,
  });

function sheetsAction(actionName: string, fixed: Record<string, unknown>, input: unknown): PreparedAction | undefined {
  const spreadsheetId = String(fixed["spreadsheetId"]);
  const range = String(fixed["range"]);
  const base = `/v4/spreadsheets/${spreadsheetId}/values`;
  const path = `${base}/${encodeURIComponent(range)}`;
  const readAll = async (http: HttpPort, s: ConnectorSession) =>
    parse(valuesResponse, ok(await sheetRequest(http, s, path, "GET"))).values;
  if (actionName === "read_range") {
    z.strictObject({}).parse(input);
    return action(false, async (http, s) => ({ values: await readAll(http, s) }));
  }
  if (actionName === "find_rows") {
    const { value } = z.strictObject({ value: z.string().trim().min(1).max(500) }).parse(input);
    const matchColumn = String(fixed["matchColumn"]);
    const limit = Number(fixed["limit"] ?? 5);
    return action(false, async (http, s) => {
      const [header = [], ...body] = await readAll(http, s);
      const at = headerIndex(header, matchColumn);
      const wanted = norm(value);
      const found = body.filter((r) => norm(r[at]).includes(wanted)).slice(0, limit);
      return {
        rows: found.map((r) =>
          Object.fromEntries(header.map((h, i) => [String(h ?? `column_${i + 1}`), r[i] ?? null])),
        ),
        count: found.length,
      };
    });
  }
  if (actionName === "append_row") {
    const columns = fixed["columns"] as string[] | undefined;
    const values: Cell[] = columns
      ? (() => {
          const named = z.strictObject(Object.fromEntries(columns.map((c) => [c, cell.optional()]))).parse(input);
          return columns.map((c) => named[c] ?? "");
        })()
      : z.strictObject({ values: z.array(cell).min(1).max(100) }).parse(input).values;
    return action(true, async (http, s) => {
      const result = parse(
        appendResponse,
        ok(await sheetRequest(http, s, `${path}:append?valueInputOption=RAW`, "POST", { values: [values] })),
      );
      return { range: result.updates.updatedRange, rows: result.updates.updatedRows };
    });
  }
  if (actionName === "update_row") {
    const columns = fixed["columns"] as string[];
    const parsed = z
      .strictObject({
        match: z.string().trim().min(1).max(500),
        values: z.strictObject(Object.fromEntries(columns.map((c) => [c, cell.optional()]))),
      })
      .parse(input);
    const start = rangeStart(range);
    return action(true, async (http, s): Promise<Json> => {
      const [header = [], ...body] = await readAll(http, s);
      const at = headerIndex(header, String(fixed["matchColumn"]));
      const index = body.findIndex((r) => norm(r[at]) === norm(parsed.match));
      if (index < 0) return { updated: false, reason: "No row has that value." };
      const row: Cell[] = header.map((_, i) => body[index]?.[i] ?? "");
      for (const [name, v] of Object.entries(parsed.values)) if (v !== undefined) row[headerIndex(header, name)] = v;
      const rowNumber = start.row + 1 + index;
      const target = `${start.sheet ? `${start.sheet}!` : ""}${columnLetter(start.col)}${rowNumber}:${columnLetter(start.col + row.length - 1)}${rowNumber}`;
      const result = parse(
        updateResponse,
        ok(
          await sheetRequest(http, s, `${base}/${encodeURIComponent(target)}?valueInputOption=RAW`, "PUT", {
            range: target,
            values: [row],
          }),
        ),
      );
      return { updated: true, range: result.updatedRange };
    });
  }
  return undefined;
}

// ---------- Zoho CRM (v8 records API with the refreshed access token) ----------

const zohoRequest = (http: HttpPort, s: ConnectorSession, path: string, method: "GET" | "POST" | "PUT", body?: Json) =>
  http({
    url: `${s.apiOrigin}${path}`,
    method,
    headers: {
      authorization: `Zoho-oauthtoken ${s.accessToken}`,
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    timeoutMs: 10_000,
  });

const zohoRecords = z.object({ data: z.array(z.record(z.string(), z.unknown())).max(200) });

function zohoAction(actionName: string, fixed: Record<string, unknown>, input: unknown): PreparedAction | undefined {
  const module = String(fixed["module"]);
  const fields = (fixed["fields"] as string[] | undefined) ?? DEFAULT_ZOHO_FIELDS;
  const writable = (fixed["writableFields"] as string[] | undefined) ?? [];
  const pinnedId = typeof fixed["recordId"] === "string" ? fixed["recordId"] : undefined;
  const values = z
    .strictObject(Object.fromEntries(writable.map((f) => [f, cell.optional()])))
    .refine((v) => Object.keys(v).length > 0, { message: "Give at least one value." });
  const idInput = pinnedId ? {} : { recordId: zohoRecordId };
  const written = async (response: HttpResponse) => {
    const result = parse(zohoWriteResponse, ok(response));
    return result.data[0].details.id;
  };
  if (actionName === "search_records") {
    const { query } = z.strictObject({ query: z.string().trim().min(2).max(200) }).parse(input);
    const limit = Number(fixed["limit"] ?? 5);
    const qs = new URLSearchParams({ word: query, fields: fields.join(","), per_page: String(limit) });
    return action(false, async (http, s) => {
      const body = ok(await zohoRequest(http, s, `/crm/v8/${module}/search?${qs}`, "GET"));
      const data = body === undefined ? [] : parse(zohoRecords, body).data;
      return { records: data.slice(0, limit).map((r) => pick(r, fields)), count: Math.min(data.length, limit) };
    });
  }
  if (actionName === "get_record") {
    const parsed = z.strictObject(idInput).parse(input) as { recordId?: string };
    const recordId = pinnedId ?? String(parsed.recordId);
    return action(false, async (http, s) => {
      const qs = new URLSearchParams({ fields: fields.join(",") });
      const body = ok(await zohoRequest(http, s, `/crm/v8/${module}/${recordId}?${qs}`, "GET"));
      const data = body === undefined ? [] : parse(zohoRecords, body).data;
      if (data.some((r) => r["id"] !== recordId)) throw fail("Zoho answered with another record.");
      return { data: data.slice(0, 1).map((r) => pick(r, fields)) };
    });
  }
  if (actionName === "create_record") {
    const record = values.parse(input);
    return action(true, async (http, s) => ({
      id: await written(await zohoRequest(http, s, `/crm/v8/${module}`, "POST", { data: [record] as Json })),
    }));
  }
  if (actionName === "update_record") {
    const parsed = z.strictObject({ ...idInput, values }).parse(input) as { recordId?: string; values: Json };
    const recordId = pinnedId ?? String(parsed.recordId);
    return action(true, async (http, s) => {
      const id = await written(
        await zohoRequest(http, s, `/crm/v8/${module}/${recordId}`, "PUT", {
          data: [{ id: recordId, ...(parsed.values as Record<string, Json>) }],
        }),
      );
      if (id !== recordId) throw fail("Zoho answered with another record.");
      return { id };
    });
  }
  if (actionName === "add_note") {
    const note = z
      .strictObject({
        recordId: zohoRecordId,
        title: z.string().trim().max(120).optional(),
        content: z.string().trim().min(1).max(5000),
      })
      .parse(input);
    return action(true, async (http, s) => ({
      id: await written(
        await zohoRequest(http, s, `/crm/v8/${module}/${note.recordId}/Notes`, "POST", {
          data: [{ Note_Title: note.title ?? "", Note_Content: note.content }],
        }),
      ),
    }));
  }
  return undefined;
}

/** Checks builder-fixed targets and model inputs before opening credentials or claiming a write. */
export function prepareConnectorAction(
  spec: { connector: IntegrationProvider; action: string; fixed: Record<string, Json> },
  input: unknown,
): PreparedAction {
  const fixed = parseConnectorFixed(spec.connector, spec.action, spec.fixed);
  if (!fixed.success) {
    throw new AppError("validation_failed", {}, { detail: "Choose a connector action supported by this provider." });
  }
  const prepared =
    // Neither has an HTTP API: `prepareEmailAction` and `prepareLookup` prepare theirs.
    spec.connector === "email" || spec.connector === "database"
      ? undefined
      : spec.connector === "odoo"
        ? odooAction(spec.action, fixed.data, input)
        : spec.connector === "google_sheets"
          ? sheetsAction(spec.action, fixed.data, input)
          : zohoAction(spec.action, fixed.data, input);
  if (!prepared) {
    throw new AppError("validation_failed", {}, { detail: "Choose a connector action supported by this provider." });
  }
  return prepared;
}
