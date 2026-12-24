import type { ChannelTemplate } from "@wakeel/contracts/browser";

/** What stands in the braces while a value is empty: the braces themselves, so nothing looks finished. */
const VARIABLE = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** The text the customer will read. The server builds the same text again from the same values. */
export function previewTemplate(
  template: Pick<ChannelTemplate, "header" | "body" | "footer">,
  values: Readonly<Record<string, string>>,
): string {
  const body = template.body.replace(VARIABLE, (whole, key: string) => {
    const value = (values[key] ?? "").replace(/\s+/g, " ").trim();
    return value || whole;
  });
  return [template.header, body, template.footer].filter(Boolean).join("\n\n");
}

export const sendable = (t: ChannelTemplate): boolean => t.status === "approved" && t.unsupported === null;

export const matches = (t: ChannelTemplate, search: string): boolean => {
  const wanted = search.trim().toLocaleLowerCase();
  return wanted === "" || `${t.name} ${t.header ?? ""} ${t.body}`.toLocaleLowerCase().includes(wanted);
};
