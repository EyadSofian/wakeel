import {
  type AgentSpecInput,
  type ConnectorAction,
  connectorActionWrites,
  connectorInputSchema,
  type IntegrationConnection,
  type IntegrationProvider,
  type ToolSpec,
} from "@wakeel/contracts/browser";
import { freeName } from "../model";

/**
 * Connector cards (ADR-120 §2, §4): each one is a provider action with sensible pinned values the
 * builder then adjusts in the inspector. The connection is the workspace's first one for that
 * provider; with none, the inspector offers Connect in place.
 */
export interface ConnectorCard {
  id: string;
  provider: IntegrationProvider;
  action: ConnectorAction;
  name: string;
  description: string;
  fixed: Record<string, unknown>;
}

export const CONNECTOR_CARDS: readonly ConnectorCard[] = [
  {
    id: "database_find",
    provider: "database",
    action: "query_database",
    name: "find_in_database",
    description:
      "Looks something up in the company's own database, such as an order or a price, and returns the real rows. Use it instead of guessing.",
    // The builder writes the query, so the card starts empty and the inspector says what is missing.
    fixed: { query: "", parameters: [], limit: 5 },
  },
  {
    id: "odoo_find",
    provider: "odoo",
    action: "search_records",
    name: "find_in_odoo",
    description:
      "Looks a product, course or customer up in Odoo by name or code and returns the real record. Use it instead of guessing a price or a date.",
    fixed: {
      model: "product.template",
      fields: ["name", "list_price", "description_sale"],
      searchFields: ["name"],
      limit: 5,
    },
  },
  {
    id: "odoo_create",
    provider: "odoo",
    action: "create_record",
    name: "create_odoo_lead",
    description: "Creates a lead in Odoo with the customer's name, phone and what they asked for, once they agree.",
    fixed: { model: "crm.lead", writableFields: ["name", "contact_name", "phone", "email_from", "description"] },
  },
  {
    id: "sheets_find",
    provider: "google_sheets",
    action: "find_rows",
    name: "find_in_sheet",
    description:
      "Finds rows in a Google Sheet whose column matches what the customer gave, such as a phone or an order number.",
    fixed: { spreadsheetId: "", range: "Sheet1!A:Z", matchColumn: "Phone", limit: 5 },
  },
  {
    id: "sheets_append",
    provider: "google_sheets",
    action: "append_row",
    name: "save_to_sheet",
    description: "Adds a row to a Google Sheet with the details the customer gave, such as a new lead or a booking.",
    fixed: { spreadsheetId: "", range: "Sheet1!A:Z", columns: ["Name", "Phone", "Request"] },
  },
  {
    id: "zoho_find",
    provider: "zoho_crm",
    action: "search_records",
    name: "find_in_zoho",
    description: "Searches Zoho CRM contacts by name, email or phone and returns what the team already knows.",
    fixed: { module: "Contacts", fields: ["Full_Name", "Email", "Phone"], limit: 5 },
  },
  {
    id: "zoho_create",
    provider: "zoho_crm",
    action: "create_record",
    name: "create_zoho_lead",
    description: "Creates a lead in Zoho CRM with the customer's details once they agree to be contacted.",
    fixed: { module: "Leads", writableFields: ["Last_Name", "First_Name", "Email", "Phone", "Description"] },
  },
  {
    id: "zoho_note",
    provider: "zoho_crm",
    action: "add_note",
    name: "add_zoho_note",
    description: "Adds a note to a Zoho CRM record with what the customer asked or decided.",
    fixed: { module: "Contacts" },
  },
  {
    id: "email_document",
    provider: "email",
    action: "send_document",
    name: "email_document",
    description:
      "E-mails the customer a Word file with the full text, such as a quiz result with every question and its correction, or study notes. Use it once the content is ready and the customer wants it.",
    fixed: { recipient: "user" },
  },
  {
    id: "email_invite",
    provider: "email",
    action: "send_invite",
    name: "send_calendar_invite",
    description:
      "E-mails the customer a calendar invitation for a session. Agree the day and the time with the customer first.",
    fixed: { recipient: "user", timeZone: "Africa/Cairo", minutes: 60 },
  },
];

export const connectorCard = (id: string) => CONNECTOR_CARDS.find((c) => c.id === id);

/** The tool a connector card adds, bound to the workspace's first connection for its provider. */
export function connectorTool(
  card: ConnectorCard,
  spec: AgentSpecInput,
  connections: readonly IntegrationConnection[],
): ToolSpec {
  const connection = connections.find((c) => c.provider === card.provider);
  return {
    kind: "connector",
    name: freeName(spec, card.name),
    description: card.description,
    approval: connectorActionWrites(card.action) ? "confirm" : "never",
    connector: card.provider,
    action: card.action,
    connectionId: connection?.id ?? "",
    fixed: card.fixed as never,
    input: connectorInputSchema(card.provider, card.action, card.fixed),
  } as ToolSpec;
}
