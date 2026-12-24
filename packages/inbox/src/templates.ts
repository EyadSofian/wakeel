import type { ProviderTemplate } from "@wakeel/channels";
import type { ChannelTemplate, TemplateUnsupported, TemplateVariable } from "@wakeel/contracts";

/**
 * Reading a WhatsApp template and filling it (ADR-133 §4). Pure: the store keeps what `readTemplate`
 * returns and the dispatcher sends what `fillTemplate` returns, so the text staff see before sending
 * is the text the customer gets.
 */

export type TemplateFields = Pick<
  ChannelTemplate,
  "name" | "language" | "category" | "status" | "header" | "body" | "footer" | "buttons" | "variables" | "unsupported"
> & { providerId: string; named: boolean };

const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const rec = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** The keys between braces in reading order, once each. */
function keysIn(text: string): string[] {
  return [...new Set([...text.matchAll(VARIABLE)].map((m) => m[1] as string))];
}

function examplesOf(component: Record<string, unknown>, keys: string[], named: boolean): TemplateVariable[] {
  const example = rec(component["example"]);
  if (named) {
    const list = Array.isArray(example["body_text_named_params"]) ? example["body_text_named_params"].map(rec) : [];
    return keys.map((key) => ({
      key,
      example: str(list.find((p) => p["param_name"] === key || p["parameter_name"] === key)?.["example"]) || null,
    }));
  }
  const rows = Array.isArray(example["body_text"]) ? example["body_text"] : [];
  const row = Array.isArray(rows[0]) ? (rows[0] as unknown[]) : [];
  // Positional values are sent in the order of their numbers, whatever order the text uses them in.
  return [...keys]
    .sort((a, b) => Number(a) - Number(b))
    .map((key) => ({ key, example: str(row[Number(key) - 1]) || null }));
}

export function readTemplate(raw: ProviderTemplate): TemplateFields {
  let header: string | null = null;
  let body = "";
  let footer: string | null = null;
  let variables: TemplateVariable[] = [];
  const buttons: string[] = [];
  let unsupported: TemplateUnsupported | null = null;
  for (const component of raw.components) {
    const text = str(component["text"]);
    switch (str(component["type"]).toUpperCase()) {
      case "HEADER":
        if (str(component["format"]).toUpperCase() !== "TEXT") unsupported ??= "header_media";
        else if (keysIn(text).length > 0) unsupported ??= "header_variable";
        header = text.slice(0, 1024) || null;
        break;
      case "BODY":
        body = text.slice(0, 4096);
        variables = examplesOf(component, keysIn(text), raw.named);
        break;
      case "FOOTER":
        footer = text.slice(0, 1024) || null;
        break;
      case "BUTTONS":
        for (const b of Array.isArray(component["buttons"]) ? component["buttons"].map(rec) : []) {
          const type = str(b["type"]).toUpperCase();
          // Only these leave with no value of their own; an OTP, a copy code or a flow needs one.
          if (type !== "QUICK_REPLY" && type !== "PHONE_NUMBER" && type !== "URL") unsupported ??= "button_variable";
          if (keysIn(str(b["url"])).length > 0) unsupported ??= "button_variable";
          if (str(b["text"])) buttons.push(str(b["text"]).slice(0, 200));
        }
        break;
      default:
        unsupported ??= "component";
    }
  }
  const category = raw.category;
  return {
    providerId: raw.id,
    name: raw.name,
    language: raw.language,
    category: category === "marketing" || category === "utility" || category === "authentication" ? category : "other",
    status: raw.status || "unknown",
    header,
    body,
    footer,
    buttons,
    variables,
    named: raw.named,
    unsupported,
  };
}

/**
 * The text a customer will read, and the values in sending order; or the keys still missing. Meta
 * refuses a value with a line break, a tab or more than four spaces in a row, so those are flattened.
 */
export function fillTemplate(
  template: Pick<TemplateFields, "header" | "body" | "footer" | "variables">,
  values: Readonly<Record<string, string>>,
): { ok: true; text: string; params: string[] } | { ok: false; missing: string[] } {
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const missing = template.variables.filter((v) => !clean(values[v.key] ?? "")).map((v) => v.key);
  if (missing.length > 0) return { ok: false, missing };
  const body = template.body.replace(VARIABLE, (_, key: string) => clean(values[key] ?? ""));
  return {
    ok: true,
    text: [template.header, body, template.footer].filter(Boolean).join("\n\n"),
    params: template.variables.map((v) => clean(values[v.key] ?? "")),
  };
}
