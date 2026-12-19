import { describe, expect, test } from "vitest";
import {
  CONNECTOR_ACTIONS,
  connectorActionWrites,
  connectorInputSchema,
  parseConnectorFixed,
} from "../src/connector-actions";
import { checkJsonSchema } from "../src/json-schema";

describe("connector actions (ADR-120 §2)", () => {
  test("every action has a fixed schema and a valid input schema", () => {
    for (const [provider, actions] of Object.entries(CONNECTOR_ACTIONS)) {
      for (const action of actions) {
        const schema = connectorInputSchema(provider as never, action, {});
        expect(checkJsonSchema(schema), `${provider}.${action}`).toEqual([]);
        expect(schema["type"]).toBe("object");
      }
    }
  });

  test("the model fills only the pinned writable fields", () => {
    const schema = connectorInputSchema("odoo", "create_record", {
      model: "crm.lead",
      writableFields: ["name", "phone"],
    });
    expect(Object.keys(schema["properties"] as object)).toEqual(["name", "phone"]);
    const update = connectorInputSchema("zoho_crm", "update_record", { module: "Leads", recordId: "12" });
    expect(update["required"]).toEqual(["values"]);
    expect(Object.keys((update["properties"] as { values: { properties: object } }).values.properties)).toEqual([
      "Description",
    ]);
  });

  test("writes are marked and unknown pairs are refused", () => {
    expect(connectorActionWrites("append_row")).toBe(true);
    expect(connectorActionWrites("search_records")).toBe(false);
    expect(parseConnectorFixed("odoo", "append_row", {}).success).toBe(false);
    expect(
      parseConnectorFixed("google_sheets", "find_rows", { spreadsheetId: "abcdefghij", range: "A:C" }).success,
    ).toBe(false);
    expect(
      parseConnectorFixed("google_sheets", "find_rows", {
        spreadsheetId: "abcdefghij",
        range: "A:C",
        matchColumn: "الهاتف",
      }).success,
    ).toBe(true);
  });
});
