import { describe, expect, test } from "vitest";
import { AgentAlerts, AgentFollowUp } from "../src/agent-spec";
import {
  CONNECTOR_ACTIONS,
  connectorActionWrites,
  connectorInputSchema,
  parseConnectorFixed,
} from "../src/connector-actions";
import { newId } from "../src/ids";
import { CreateIntegrationRequest } from "../src/integrations";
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

describe("e-mail cards and settings (ADR-130)", () => {
  test("the model is offered an address only when the card allows one", () => {
    const keys = (recipient: string) =>
      Object.keys(
        (connectorInputSchema("email", "send_document", { recipient }) as { properties: Record<string, unknown> })
          .properties,
      );
    expect(keys("user")).not.toContain("email");
    expect(keys("given")).toContain("email");
    expect(connectorActionWrites("send_document")).toBe(true);
    expect(connectorActionWrites("send_invite")).toBe(true);
  });

  test("a card defaults to the account's address, and a zone must exist", () => {
    expect(parseConnectorFixed("email", "send_invite", {}).data).toEqual({
      recipient: "user",
      timeZone: "Africa/Cairo",
      minutes: 60,
    });
    expect(parseConnectorFixed("email", "send_invite", { timeZone: "Mars/Base" }).success).toBe(false);
    expect(parseConnectorFixed("email", "send_document", { recipient: "anyone" }).success).toBe(false);
  });

  const mailbox = {
    provider: "email",
    name: "Support",
    host: "SMTP.Example.com",
    port: 465,
    username: "u",
    password: "p",
    fromEmail: "a@b.test",
  };
  test.each([
    [{ host: "127.0.0.1" }],
    [{ host: "localhost" }],
    [{ host: "a.test/path" }],
    [{ port: 25 }],
    [{ fromName: "x\nBcc: y" }],
  ])("refuses a mailbox with %j", (bad) => {
    expect(CreateIntegrationRequest.parse(mailbox)).toMatchObject({ host: "smtp.example.com" });
    expect(CreateIntegrationRequest.safeParse({ ...mailbox, ...bad }).success).toBe(false);
  });

  test("alerts need an address and a reason; a follow-up stays within a day", () => {
    const connectionId = newId("int");
    expect(AgentAlerts.safeParse({ connectionId, to: [] }).success).toBe(false);
    expect(
      AgentAlerts.safeParse({ connectionId, to: ["a@b.test"], newConversation: false, handoff: false }).success,
    ).toBe(false);
    expect(AgentAlerts.parse({ connectionId, to: ["a@b.test"] })).toMatchObject({
      newConversation: true,
      handoff: true,
    });
    expect(AgentFollowUp.safeParse({ minutes: 0 }).success).toBe(false);
    expect(AgentFollowUp.safeParse({ minutes: 1441 }).success).toBe(false);
  });
});
