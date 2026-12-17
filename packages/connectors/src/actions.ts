import { AppError, type IntegrationProvider, type Json } from "@wakeel/contracts";
import { z } from "zod";
import { type HttpPort, type HttpRequest, jsonOf } from "./http";

interface ConnectorSession {
  accessToken: string;
  apiOrigin: string;
  redact?: readonly string[];
}

interface PreparedAction {
  writes: boolean;
  send(http: HttpPort, session: ConnectorSession): Promise<Json>;
}

const sheetsTarget = z.strictObject({
  spreadsheetId: z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  range: z.string().trim().min(1).max(250),
});
const cell = z.union([z.string().max(5000), z.number(), z.boolean(), z.null()]);
const rows = z.array(z.array(cell).max(100)).max(200);
const valuesResponse = z.object({ values: rows.default([]) });
const appendResponse = z.object({
  updates: z.object({ updatedRange: z.string().max(500), updatedRows: z.number().int().nonnegative() }),
});
const zohoTarget = z.strictObject({
  module: z.enum(["Leads", "Contacts", "Deals", "Accounts"]),
  recordId: z.string().regex(/^\d{1,30}$/),
});
const zohoReadResponse = z.object({
  data: z
    .array(
      z.object({
        id: z.string().regex(/^\d{1,30}$/),
        Full_Name: z.string().max(400).nullish(),
        Deal_Name: z.string().max(400).nullish(),
        Account_Name: z.string().max(400).nullish(),
        Description: z.string().max(5000).nullish(),
      }),
    )
    .max(1),
});

const zohoUpdateResponse = z.object({
  data: z.tuple([
    z.object({
      status: z.literal("success"),
      details: z.object({ id: z.string().regex(/^\d{1,30}$/) }),
    }),
  ]),
});

function redactResult(value: Json, secrets: readonly string[]): Json {
  if (typeof value === "string") {
    return secrets.reduce((text, secret) => text.replaceAll(secret, () => "[redacted]"), value);
  }
  if (Array.isArray(value)) return value.map((item) => redactResult(item, secrets));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactResult(item, secrets)]));
}

function request(
  method: HttpRequest["method"],
  path: string,
  schema: z.ZodType<Json>,
  writes: boolean,
  payload?: Json,
  zoho = false,
): PreparedAction {
  return {
    writes,
    async send(http, session) {
      const response = await http({
        url: `${session.apiOrigin}${path}`,
        method,
        headers: {
          authorization: `${zoho ? "Zoho-oauthtoken" : "Bearer"} ${session.accessToken}`,
          ...(payload !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        timeoutMs: 10_000,
      });
      if (response.status < 200 || response.status >= 300) throw new AppError("connector_request_failed");
      const parsed = schema.safeParse(jsonOf(response));
      if (!parsed.success) throw new AppError("connector_request_failed");
      // Decode JSON before masking so escape sequences cannot hide known credentials.
      const secrets = [session.accessToken, ...(session.redact ?? [])]
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
      return redactResult(parsed.data, secrets);
    },
  };
}

/** Checks builder-fixed targets and model inputs before opening credentials or claiming a write. */
export function prepareConnectorAction(
  spec: { connector: IntegrationProvider; action: string; fixed: Record<string, Json> },
  input: unknown,
): PreparedAction {
  if (spec.connector === "google_sheets") {
    const { spreadsheetId, range } = sheetsTarget.parse(spec.fixed);
    const path = `/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}`;
    if (spec.action === "read_range") {
      z.strictObject({}).parse(input);
      return request("GET", path, valuesResponse, false);
    }
    if (spec.action === "append_row") {
      const { values } = z.strictObject({ values: z.array(cell).min(1).max(100) }).parse(input);
      return request(
        "POST",
        `${path}:append?valueInputOption=RAW`,
        appendResponse.transform((r) => ({ range: r.updates.updatedRange, rows: r.updates.updatedRows })),
        true,
        { values: [values] },
      );
    }
  }
  if (spec.connector === "zoho_crm") {
    const { module, recordId } = zohoTarget.parse(spec.fixed);
    const path = `/crm/v8/${module}/${recordId}`;
    if (spec.action === "get_record") {
      z.strictObject({}).parse(input);
      const response = zohoReadResponse.refine(({ data }) => data.every(({ id }) => id === recordId));
      return request("GET", path, response, false, undefined, true);
    }
    if (spec.action === "update_record") {
      const { description } = z.strictObject({ description: z.string().min(1).max(5000) }).parse(input);
      const response = zohoUpdateResponse
        .refine(({ data }) => data[0].details.id === recordId)
        .transform(({ data }) => ({ id: data[0].details.id }));
      return request("PUT", path, response, true, { data: [{ id: recordId, Description: description }] }, true);
    }
  }
  throw new AppError("validation_failed", {}, { detail: "Choose a connector action supported by this provider." });
}
