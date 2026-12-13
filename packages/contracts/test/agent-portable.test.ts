import { describe, expect, test } from "vitest";
import { AgentExport, importableAgentSpec } from "../src/agent-portable";
import { AgentSpec, agentSecrets } from "../src/agent-spec";
import { newId } from "../src/ids";

/** An agent with every kind of reference an export carries: knowledge, a table tool, secrets. */
const spec = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "أنت مساعد مبيعات لشركة تدريب هندسي. أجب من قاعدة المعرفة فقط، ولا تخترع أسعارًا.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [{ kbId: newId("kb"), name: "courses", description: "Course outlines and FAQs in Arabic and English." }],
  tools: [
    { kind: "table", name: "course_prices", description: "Prices of every course per country.", tableId: newId("tbl") },
    {
      kind: "http",
      name: "create_lead",
      description: "Registers an interested customer in the CRM.",
      method: "POST",
      url: "https://crm.example.com/api/leads",
      headers: { Authorization: { secret: "CRM_TOKEN" }, "X-Source": "wakeelk" },
    },
    {
      kind: "http",
      name: "lookup_lead",
      description: "Finds a customer in the CRM by phone.",
      method: "GET",
      url: "https://crm.example.com/api/leads/{phone}",
      headers: { Authorization: { secret: "CRM_TOKEN" } },
    },
    {
      kind: "mcp",
      name: "calendar",
      description: "Books a call with the sales team.",
      url: "https://mcp.example.com/calendar",
      auth: { secret: "CALENDAR_KEY" },
      allow: ["book"],
    },
    { kind: "handoff", name: "talk_to_human", description: "Passes the chat to a sales person when asked." },
  ],
  subagents: [
    {
      name: "course_advisor",
      description: "Compares courses and recommends one for the customer's goal.",
      instructions: "Compare the courses the main agent names and recommend one, citing the knowledge base.",
      tools: ["course_prices", "lookup_lead"],
      knowledge: ["courses"],
    },
  ],
});

describe("agentSecrets (ADR-099 §2)", () => {
  test("lists each secret name once with the tools that read it, in name order", () => {
    expect(agentSecrets(spec)).toEqual([
      { name: "CALENDAR_KEY", tools: ["calendar"] },
      { name: "CRM_TOKEN", tools: ["create_lead", "lookup_lead"] },
    ]);
  });

  test("an agent without HTTP or MCP secrets has none", () => {
    expect(agentSecrets({ ...spec, tools: [] })).toEqual([]);
  });
});

describe("importableAgentSpec (ADR-099 §3)", () => {
  test("drops knowledge and table tools, which belong to the bot the file came from", () => {
    const { spec: imported, dropped } = importableAgentSpec(spec);
    expect(dropped).toEqual([
      { kind: "knowledge", name: "courses" },
      { kind: "table", name: "course_prices" },
    ]);
    expect(imported.knowledge).toEqual([]);
    expect(imported.tools.map((t) => t.name)).toEqual(["create_lead", "lookup_lead", "calendar", "talk_to_human"]);
    // The sub-agent forgets what was dropped and keeps the rest, so the spec still parses.
    expect(imported.subagents[0]).toMatchObject({ tools: ["lookup_lead"], knowledge: [] });
    expect(() => AgentSpec.parse(imported)).not.toThrow();
  });

  test("a spec with nothing workspace-bound comes through unchanged", () => {
    const plain = AgentSpec.parse({ ...spec, knowledge: [], tools: [spec.tools[4]], subagents: [] });
    expect(importableAgentSpec(plain)).toEqual({ spec: plain, dropped: [] });
  });
});

describe("AgentExport", () => {
  test("accepts this platform's agent file and refuses a workflow bot file or a newer format", () => {
    const file = { format: "wakeel.agent", formatVersion: 1, exportedAt: "2026-12-13T10:00:00.000Z", spec };
    expect(AgentExport.safeParse(file).success).toBe(true);
    expect(AgentExport.safeParse({ ...file, format: "wakeel.bot" }).success).toBe(false);
    expect(AgentExport.safeParse({ ...file, formatVersion: 2 }).success).toBe(false);
  });
});
