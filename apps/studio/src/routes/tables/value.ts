import { type Column, Json } from "@wakeel/contracts/browser";
import type { PageT } from "../../i18n/page-copy";
import type { TablesKey } from "./copy";

export function displayCell(value: Json | undefined) {
  if (value == null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** Reads what was typed into a cell as the column's type. Throws an `Error` whose message is translated with `t`. */
export function parseCell(column: Column, value: string, t: PageT<TablesKey>): Json {
  if (value === "") {
    if (column.required) throw new Error(t("tables.value.required", { column: column.name }));
    return null;
  }
  switch (column.type) {
    case "number":
      if (value.trim() && Number.isFinite(Number(value))) return Number(value);
      throw new Error(t("tables.value.number"));
    case "boolean":
      if (value === "true" || value === "false") return value === "true";
      throw new Error(t("tables.value.boolean"));
    case "json": {
      try {
        return Json.parse(JSON.parse(value));
      } catch {
        throw new Error(t("tables.value.json"));
      }
    }
    default:
      return value;
  }
}
