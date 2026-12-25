import { z } from "zod";
import { DatabaseParameter } from "./database-query";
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
  email: ["send_document", "send_invite"],
  database: ["query_database"],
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
  "send_document",
  "send_invite",
  "query_database",
]);
export type ConnectorAction = z.infer<typeof ConnectorAction>;

/** Actions that change the customer's system; they default to approval and use a write claim (ADR-121). */
export const CONNECTOR_WRITE_ACTIONS: ReadonlySet<ConnectorAction> = new Set([
  "create_record",
  "update_record",
  "add_note",
  "append_row",
  "update_row",
  "send_document",
  "send_invite",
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

/**
 * ADR-130 §2: who an e-mail card may write to. `user` is only the address the channel gave for this
 * person; `given` also accepts one the customer typed, which they confirm before it is sent.
 */
export const EmailRecipient = z.enum(["user", "given"]);
export type EmailRecipient = z.infer<typeof EmailRecipient>;

export const TimeZone = z
  .string()
  .max(64)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "Use a time zone name, such as Africa/Cairo.");

const EMAIL_LIMITS = { title: 200, summary: 2_000, sections: 60, heading: 300, text: 6_000 } as const;
const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n\0]*$/, "Use one line.");
const givenEmail = z.email().max(200);

/** What the model fills for a document: text only, never HTML. The platform draws the file. */
export const EmailDocumentInput = z.strictObject({
  email: givenEmail.optional(),
  title: line(EMAIL_LIMITS.title),
  summary: z.string().trim().max(EMAIL_LIMITS.summary).optional(),
  sections: z
    .array(
      z.strictObject({
        heading: z.string().trim().max(EMAIL_LIMITS.heading).optional(),
        text: z.string().trim().min(1).max(EMAIL_LIMITS.text),
        mark: z.enum(["correct", "incorrect"]).optional(),
      }),
    )
    .min(1)
    .max(EMAIL_LIMITS.sections),
});
export type EmailDocumentInput = z.infer<typeof EmailDocumentInput>;

export const EmailInviteInput = z.strictObject({
  email: givenEmail.optional(),
  title: line(EMAIL_LIMITS.title),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Write the date as YYYY-MM-DD."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Write the time as HH:MM, 24-hour."),
  minutes: z.number().int().min(5).max(480).optional(),
  description: z.string().trim().max(2_000).optional(),
});
export type EmailInviteInput = z.infer<typeof EmailInviteInput>;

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
  email: {
    send_document: z.strictObject({ recipient: EmailRecipient.default("user") }),
    send_invite: z.strictObject({
      recipient: EmailRecipient.default("user"),
      timeZone: TimeZone.default("Africa/Cairo"),
      minutes: z.number().int().min(5).max(480).default(60),
    }),
  },
  database: {
    /** ADR-137 §3: the builder's query and the values it needs. The model never sees either the query or the values the platform fills. */
    query_database: z.strictObject({
      query: z.string().trim().min(1, "Write a query.").max(8_000),
      parameters: z
        .array(DatabaseParameter)
        .max(10)
        .default([])
        .refine((list) => new Set(list.map((p) => p.name)).size === list.length, "Use each name once."),
      limit,
    }),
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
  if (provider === "database") {
    const asked = ((fixed["parameters"] ?? []) as DatabaseParameter[]).filter((p) => p.endUser === undefined);
    const kinds = {
      text: { type: "string", maxLength: 500 },
      number: { type: "number" },
      boolean: { type: "boolean" },
      date: { type: "string" },
    } as const;
    return obj(
      Object.fromEntries(
        asked.map((p) => [
          p.name,
          {
            ...kinds[p.type],
            description: `${p.description || p.name.replaceAll("_", " ")}${p.type === "date" ? " As YYYY-MM-DD." : ""}`,
          },
        ]),
      ),
      asked.map((p) => p.name),
    );
  }
  if (provider === "email") {
    const given = fixed["recipient"] === "given";
    const email: Record<string, JsonSchema> = given
      ? { email: str("The address the customer gave. Leave it out to use the address on their account.") }
      : {};
    if (action === "send_document")
      return obj(
        {
          ...email,
          title: str("What the document is, in the customer's language. It is the subject too.", {
            minLength: 1,
            maxLength: EMAIL_LIMITS.title,
          }),
          summary: str("A short result or introduction, such as a score.", { maxLength: EMAIL_LIMITS.summary }),
          sections: {
            type: "array",
            // The model's schema subset has no list bounds; EmailDocumentInput enforces them.
            description: `The parts of the document in order, such as one per question or topic, at least one and at most ${EMAIL_LIMITS.sections}. Plain text.`,
            items: obj(
              {
                heading: str("The part's heading, such as the question.", { maxLength: EMAIL_LIMITS.heading }),
                text: str("The part's text. Start each point on its own line.", {
                  minLength: 1,
                  maxLength: EMAIL_LIMITS.text,
                }),
                mark: {
                  type: "string",
                  enum: ["correct", "incorrect"],
                  description: "Only for an answered question: whether the customer's answer was right.",
                },
              },
              ["text"],
            ),
          },
        },
        ["title", "sections"],
      );
    if (action === "send_invite")
      return obj(
        {
          ...email,
          title: str("What the event is.", { minLength: 1, maxLength: EMAIL_LIMITS.title }),
          date: str("The day, as YYYY-MM-DD."),
          time: str(`The start time in ${String(fixed["timeZone"] ?? "the set time zone")}, as HH:MM, 24-hour.`),
          minutes: { type: "integer", minimum: 5, maximum: 480, description: "How long it lasts, when not the usual." },
          description: str("What to do in it.", { maxLength: 2_000 }),
        },
        ["title", "date", "time"],
      );
  }
  return obj({});
}
