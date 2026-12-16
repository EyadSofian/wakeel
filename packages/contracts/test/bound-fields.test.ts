import { describe, expect, test } from "vitest";
import { AgentSpec, boundFieldNames, HttpToolSpec } from "../src/agent-spec";
import { AppError } from "../src/app-error";

/** ADR-110 §3: body and path fields an HTTP tool takes from the conversation, never from the model. */

const tool = (extra: Record<string, unknown>) => ({
  kind: "http",
  name: "save_answer",
  description: "Saves the trainee's answer to one survey question.",
  method: "POST",
  url: "https://hub.example.com/agent/v1/conversations/{conversationId}/answers",
  input: {
    type: "object",
    properties: { question: { type: "string" }, answer: { type: "string" } },
    required: ["question", "answer"],
  },
  ...extra,
});

describe("HttpToolSpec.bind", () => {
  test("takes the end user's profile fields, an attribute, the conversation and fixed values", () => {
    const t = HttpToolSpec.parse(
      tool({
        bind: {
          conversationId: { endUser: "attribute", key: "chatwootConversationId" },
          phone: { endUser: "phone" },
          name: { endUser: "name" },
          email: { endUser: "email" },
          locale: { endUser: "locale" },
          thread: { endUser: "conversation" },
          resolvedReentry: { value: true },
          tags: { value: ["survey", "استبيان"] },
        },
      }),
    );
    expect(t.bind?.["conversationId"]).toEqual({ endUser: "attribute", key: "chatwootConversationId" });
    expect(t.bind?.["resolvedReentry"]).toEqual({ value: true });
    expect(boundFieldNames(t)).toEqual([
      "conversationId",
      "email",
      "locale",
      "name",
      "phone",
      "resolvedReentry",
      "tags",
      "thread",
    ]);
  });

  test("is optional, so every spec from before ADR-110 parses unchanged", () => {
    const t = HttpToolSpec.parse(tool({}));
    expect(t.bind).toBeUndefined();
    expect(boundFieldNames(t)).toEqual([]);
  });

  test("refuses a field the model also fills, so the model never sees a bound field", () => {
    const shown = HttpToolSpec.safeParse(tool({ bind: { answer: { endUser: "phone" } } }));
    expect(shown.success).toBe(false);
    expect(shown.error?.issues[0]?.path).toEqual(["bind", "answer"]);
    expect(shown.error?.issues[0]?.message).toMatch(/model/);

    const required = HttpToolSpec.safeParse(
      tool({
        input: { type: "object", properties: {}, required: ["conversationId"] },
        bind: { conversationId: { endUser: "conversation" } },
      }),
    );
    expect(required.success).toBe(false);
  });

  test("refuses an unknown source, an attribute without a key and a mixed source", () => {
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { endUser: "credential" } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { endUser: "address" } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { endUser: "attribute" } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { endUser: "attribute", key: "" } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { endUser: "phone", value: 1 } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: {} } })).success).toBe(false);
  });

  test("refuses a fixed value longer than 1,000 characters as JSON, and field names a path cannot hold", () => {
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { value: "a".repeat(998) } } })).success).toBe(true);
    expect(HttpToolSpec.safeParse(tool({ bind: { x: { value: "a".repeat(999) } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { "a-b": { value: 1 } } })).success).toBe(false);
    expect(HttpToolSpec.safeParse(tool({ bind: { "": { value: 1 } } })).success).toBe(false);
  });

  test("an agent with bound fields parses whole", () => {
    const spec = AgentSpec.parse({
      specVersion: 1,
      name: "Engosoft survey",
      instructions: "Ask the trainee the survey questions one at a time and save each answer.",
      model: { id: "gpt-6.1-terra" },
      tools: [tool({ bind: { conversationId: { endUser: "attribute", key: "chatwootConversationId" } } })],
    });
    expect(spec.tools[0]).toMatchObject({ bind: { conversationId: { key: "chatwootConversationId" } } });
  });
});

describe("agent_bound_field_missing", () => {
  test("is a 409 that names the field and says where it comes from", () => {
    const e = new AppError("agent_bound_field_missing", { field: "chatwootConversationId" });
    expect(e.status).toBe(409);
    expect(e.title).toBe("This conversation has no chatwootConversationId from its channel");
    expect(e.fix).toMatch(/channel sends it/);
  });
});
