import { z } from "zod";
import type { IntegrationProvider } from "./integrations";

/**
 * Connector actions (ADR-120 §2): what each provider's card can do, what the builder pins on the
 * card (`fixed`) and what the model may fill (`input`). The model never chooses the connection,
 * the model or module, the sheet or the fields it may write: those are fixed here and checked
 * again by the worker before any credential is opened.
 */

export const CONNECTOR_ACTIONS = {
  odoo: ["search_records", "get_record", "create_record", "update_record"],
  google_sheets: ["read_range", "find_rows", "append_row", "update_row"],
  zoho_crm: ["search_records", "get_record", "create_record", "update_record", "add_note"],
} as const satisfies Record<IntegrationProvider, readonly string[]>;

export const ConnectorAction = z.enum([
  "search_records",
  "get_record",
  "create_record",
  "update_record",
  "add_note",
  "read_range",
  "find_rows",
  "append_row",
  "update_row",
]);
export type ConnectorAction = z.infer<typeof ConnectorAction>;

/** Actions that change the customer's system; they default to approval and use a write claim (ADR-121). */
export const CONNECTOR_WRITE_ACTIONS: ReadonlySet<ConnectorAction> = new Set([
  "create_record",
  "update_record",
  "add_note",
  "append_row",
  "update_row",
]);

export const connectorActionWrites = (action: string): boolean =>
  CONNECTOR_WRITE_ACTIONS.has(action as ConnectorAction);

export const isConnectorAction = (provider: IntegrationProvider, action: string): boolean =>
  (CONNECTOR_ACTIONS[provider] as readonly string[]).includes(action);

/** A field or column name the builder allows; never an expression. */
const fieldName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/, "Use a field's technical name.");
const fieldList = (max: number) => z.array(fieldName).min(1).max(max);
const odooModel = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z0-9_]+){0,5}$/, "Use the model's technical name, such as res.partner.");
const limit = z.number().int().min(1).max(50).default(5);

const sheetId = z.string().regex(/^[A-Za-z0-9_-]{10,200}$/, "Paste the id from the sheet's address.");
const a1Range = z.string().trim().min(1).max(250);
const column = z.string().trim().min(1).max(100);
const sheetBase = { spreadsheetId: sheetId, range: a1Range };

export const ZohoModule = z.enum(["Leads", "Contacts", "Deals", "Accounts"]);
export type ZohoModule = z.infer<typeof ZohoModule>;
const zohoRecordId = z.string().regex(/^\d{1,30}$/);

/** The pinned values each action needs. Unknown keys are refused so nothing hidden rides along. */
export const CONNECTOR_FIXED = {
  odoo: {
    search_records: z.strictObject({ model: odooModel, fields: fieldList(30), searchFields: fieldList(5), limit }),
    get_record: z.strictObject({ model: odooModel, fields: fieldList(30) }),
    create_record: z.strictObject({ model: odooModel, writableFields: fieldList(30) }),
    update_record: z.strictObject({ model: odooModel, writableFields: fieldList(30) }),
  },
  google_sheets: {
    read_range: z.strictObject(sheetBase),
    find_rows: z.strictObject({ ...sheetBase, matchColumn: column, limit }),
    append_row: z.strictObject({ ...sheetBase, columns: z.array(column).min(1).max(50).optional() }),
    update_row: z.strictObject({ ...sheetBase, matchColumn: column, columns: z.array(column).min(1).max(50) }),
  },
  zoho_crm: {
    search_records: z.strictObject({ module: ZohoModule, fields: fieldList(20), limit }),
    get_record: z.strictObject({
      module: ZohoModule,
      recordId: zohoRecordId.optional(),
      fields: fieldList(20).optional(),
    }),
    create_record: z.strictObject({ module: ZohoModule, writableFields: fieldList(30) }),
    update_record: z.strictObject({
      module: ZohoModule,
      recordId: zohoRecordId.optional(),
      writableFields: fieldList(30).default(["Description"]),
    }),
    add_note: z.strictObject({ module: ZohoModule }),
  },
} as const;

/** Parses the pinned values of one action, or says why the pair is not offered. */
export function parseConnectorFixed(
  provider: IntegrationProvider,
  action: string,
  fixed: unknown,
): z.ZodSafeParseResult<Record<string, unknown>> {
  const table = CONNECTOR_FIXED[provider] as Record<string, z.ZodType<Record<string, unknown>>>;
  const schema = isConnectorAction(provider, action) ? table[action] : undefined;
  if (!schema) return z.never().safeParse(fixed) as z.ZodSafeParseResult<Record<string, unknown>>;
  return schema.safeParse(fixed);
}

type JsonSchema = Record<string, unknown>;
const str = (description: string, extra: JsonSchema = {}): JsonSchema => ({ type: "string", description, ...extra });
const scalar = (description: string): JsonSchema => ({ type: ["string", "number", "boolean", "null"], description });
const obj = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
});
const valuesOf = (fields: readonly string[], what: string): JsonSchema =>
  obj(Object.fromEntries(fields.map((f) => [f, scalar(`${what} ${f}.`)])));

/**
 * The input schema the model sees for an action, derived from what the builder pinned. Studio
 * writes it into the tool's `input` so the model prompt and the run check agree.
 */
export function connectorInputSchema(provider: IntegrationProvider, action: string, rawFixed: unknown): JsonSchema {
  const parsed = parseConnectorFixed(provider, action, rawFixed);
  const fixed = (parsed.success ? parsed.data : {}) as Record<string, unknown>;
  const list = (key: string): string[] => (Array.isArray(fixed[key]) ? (fixed[key] as string[]) : []);
  if (provider === "odoo") {
    if (action === "search_records")
      return obj({ query: str("Words to look for, such as a name, a code or a phone number.", { minLength: 1 }) }, [
        "query",
      ]);
    if (action === "get_record")
      return obj({ id: { type: "integer", description: "The record id.", minimum: 1 } }, ["id"]);
    if (action === "create_record") return valuesOf(list("writableFields"), "The value of");
    if (action === "update_record")
      return obj(
        {
          id: { type: "integer", description: "The record id.", minimum: 1 },
          values: valuesOf(list("writableFields"), "The new value of"),
        },
        ["id", "values"],
      );
  }
  if (provider === "google_sheets") {
    if (action === "read_range") return obj({});
    if (action === "find_rows")
      return obj({ value: str(`The value to look for in the ${String(fixed["matchColumn"] ?? "")} column.`) }, [
        "value",
      ]);
    if (action === "append_row") {
      const columns = list("columns");
      if (columns.length > 0) return valuesOf(columns, "The value for column");
      return obj(
        {
          values: {
            type: "array",
            description: "The cells of the new row, in column order.",
            items: scalar("A cell."),
          },
        },
        ["values"],
      );
    }
    if (action === "update_row")
      return obj(
        {
          match: str(`The ${String(fixed["matchColumn"] ?? "")} value of the row to change.`),
          values: valuesOf(list("columns"), "The new value for column"),
        },
        ["match", "values"],
      );
  }
  if (provider === "zoho_crm") {
    const needsId = typeof fixed["recordId"] !== "string";
    const recordId = { recordId: str("The Zoho record id.") };
    if (action === "search_records")
      return obj({ query: str("Words to look for, at least two letters.", { minLength: 2 }) }, ["query"]);
    if (action === "get_record") return needsId ? obj(recordId, ["recordId"]) : obj({});
    if (action === "create_record") return valuesOf(list("writableFields"), "The value of");
    if (action === "update_record")
      return obj(
        { ...(needsId ? recordId : {}), values: valuesOf(list("writableFields"), "The new value of") },
        needsId ? ["recordId", "values"] : ["values"],
      );
    if (action === "add_note")
      return obj({ ...recordId, title: str("A short title."), content: str("The note.", { minLength: 1 }) }, [
        "recordId",
        "content",
      ]);
  }
  return obj({});
}
