/**
 * The Autonomous Node's live Odoo lookup: read-only JSON-RPC from the sandbox (through egress), with
 * the models, methods and row counts fixed in the tool's own code, so neither the model nor an
 * injected instruction can widen it. Aggregate business figures come from Insights Hub instead
 * (one source of numbers); this tool answers single-record questions, such as one lead's history or
 * who registered for one event.
 */
import { newElementId } from "@wakeel/contracts";
import type { CodeTool } from "./mcp-tools";

/** What the tool may read. Payroll, contracts and private employee data stay out of it. */
export const ODOO_MODELS = [
  "crm.lead",
  "crm.stage",
  "crm.team",
  "utm.source",
  "utm.campaign",
  "utm.medium",
  "event.event",
  "event.event.ticket",
  "event.registration",
  "sale.order",
  "product.template",
  "slide.channel",
] as const;
export const ODOO_METHODS = ["search_read", "search_count", "read_group"] as const;
export const ODOO_MAX_ROWS = 50;

const source = `const MODELS = ${JSON.stringify(ODOO_MODELS)};
const METHODS = ${JSON.stringify(ODOO_METHODS)};
if (!MODELS.includes(input.model)) throw new Error("odooLookup reads only: " + MODELS.join(", ") + ". Use the workspace tools for anything else.");
if (!METHODS.includes(input.method)) throw new Error("odooLookup only reads: use search_read, search_count or read_group.");
const domain = Array.isArray(input.domain) ? input.domain : [];
const limit = Math.min(Math.max(1, Number(input.limit) || 20), ${ODOO_MAX_ROWS});
const fields = Array.isArray(input.fields) && input.fields.length ? input.fields.slice(0, 25) : ["display_name"];
const call = async (service, method, args) => {
  const res = await fetch(env.ODOO_URL + "/jsonrpc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args } }),
  });
  if (!res.ok) throw new Error("Odoo answered HTTP " + res.status + ". Say the record could not be read right now.");
  const body = await res.json();
  if (body.error) throw new Error("Odoo refused: " + ((body.error.data && body.error.data.message) || body.error.message));
  return body.result;
};
const uid = await call("common", "authenticate", [env.ODOO_DB, env.ODOO_LOGIN, env.ODOO_API_KEY, {}]);
if (!uid) throw new Error("Odoo refused the bot's login. Tell the user the CRM is not reachable.");
const kw = { context: { lang: "ar_001", tz: "Africa/Cairo" } };
let args;
if (input.method === "search_count") args = [domain];
else if (input.method === "read_group") {
  if (!Array.isArray(input.groupBy) || !input.groupBy.length) throw new Error("read_group needs groupBy, e.g. [\\"source_id\\"].");
  args = [domain, fields, input.groupBy.slice(0, 2)];
  Object.assign(kw, { lazy: false, limit });
} else {
  args = [domain];
  Object.assign(kw, { fields, limit, order: typeof input.order === "string" ? input.order : "id desc" });
}
const result = await call("object", "execute_kw", [env.ODOO_DB, uid, env.ODOO_API_KEY, input.model, input.method, args, kw]);
return { source: "Odoo (live)", model: input.model, method: input.method, domain, result };`;

export function odooLookupTool(): CodeTool {
  return {
    id: newElementId("tool"),
    type: "code",
    name: "odooLookup",
    description:
      "Read live records from Engosoft's Odoo, read only: one lead and its stage, source and salesperson; one event's dates, seats and registrations; one sales order. " +
      "Use it for single records or a short list. For totals, rates, revenue, lead counts by day or source, use the Insights Hub tools instead (they are the one source of business figures). " +
      `Models: ${ODOO_MODELS.join(", ")}. Dates in domains are UTC "YYYY-MM-DD HH:MM:SS".`,
    input: {
      type: "object",
      properties: {
        model: { type: "string", enum: [...ODOO_MODELS] },
        method: { type: "string", enum: [...ODOO_METHODS] },
        domain: {
          type: "array",
          description:
            'Odoo domain, e.g. [["phone","ilike","5551234"]] or [["create_date",">=","2026-11-29 00:00:00"]].',
        },
        fields: { type: "array", items: { type: "string" }, description: "Fields to return; keep it short." },
        groupBy: { type: "array", items: { type: "string" }, description: "read_group only, at most two fields." },
        order: { type: "string", description: 'search_read only, e.g. "create_date desc".' },
        limit: { type: "integer", minimum: 1, maximum: ODOO_MAX_ROWS },
      },
      required: ["model", "method"],
    },
    source,
    sideEffects: false,
    timeoutMs: 30_000,
  };
}
