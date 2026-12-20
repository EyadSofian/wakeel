import { describe, expect, test } from "vitest";
import { AgentRunEvent } from "../src/agent-run";
import {
  AgentSpec,
  approvalTools,
  ConnectorToolSpec,
  defaultApproval,
  searchToolName,
  ToolSpec,
  unconfirmedWriteTools,
} from "../src/agent-spec";
import { newId } from "../src/ids";

const kbId = newId("kb");
const tableId = newId("tbl");

/** An Arabic customer-service agent with every kind of tool, the shape the Architect produces. */
const full = {
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "أنت مساعد مبيعات لشركة تدريب هندسي. أجب من قاعدة المعرفة فقط، ولا تخترع أسعارًا.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [{ kbId, name: "courses", description: "Course descriptions, outlines and FAQs in Arabic and English." }],
  tools: [
    { kind: "table", name: "course_prices", description: "Prices of every course per country.", tableId },
    {
      kind: "http",
      name: "create_lead",
      description: "Registers an interested customer in the CRM.",
      method: "POST",
      url: "https://crm.example.com/api/leads",
      headers: { Authorization: { secret: "CRM_TOKEN" } },
      input: {
        type: "object",
        properties: { name: { type: "string" }, phone: { type: "string" } },
        required: ["name"],
      },
      approval: "always",
    },
    { kind: "handoff", name: "talk_to_human", description: "Passes the chat to a sales person when asked." },
  ],
  subagents: [
    {
      name: "course_advisor",
      description: "Compares courses and recommends one for the customer's goal and budget.",
      instructions: "Compare the courses the main agent names and recommend one, citing the knowledge base.",
      tools: ["course_prices"],
      knowledge: ["courses"],
    },
  ],
} as const;

describe("AgentSpec", () => {
  test("parses a full agent and fills defaults", () => {
    const spec = AgentSpec.parse(full);
    expect(spec.language).toBe("auto");
    expect(spec.model).toEqual({ id: "gpt-6.1-terra", fallbacks: [], reasoning: "auto" });
    expect(spec.limits).toEqual({ modelCalls: 12, toolCalls: 24, turnSeconds: 120 });
    expect(spec.knowledge[0]).toMatchObject({ topK: 6, autoRetrieve: false, cards: true, cardPrices: true });
    expect(spec.tools[0]).toMatchObject({ approval: "never", access: "read" });
    expect(approvalTools(spec)).toEqual(["create_lead"]);
    expect(searchToolName(spec.knowledge[0]!)).toBe("search_courses");
    expect(searchToolName({ name: "search_faq" })).toBe("search_faq");
  });

  test("accepts pinned connector tools and rejects mismatched actions or top-level credentials", () => {
    const tool = {
      kind: "connector",
      name: "read_sales",
      description: "Read the current sales sheet.",
      connector: "google_sheets",
      action: "read_range",
      connectionId: newId("int"),
      fixed: { spreadsheetId: "fixture_sheet_0001", range: "Sales!A:A" },
      input: { type: "object" },
    };
    expect(ConnectorToolSpec.parse(tool)).toMatchObject({ approval: "confirm" });
    expect(ConnectorToolSpec.safeParse({ ...tool, action: "get_record" }).success).toBe(false);
    expect(ConnectorToolSpec.safeParse({ ...tool, accessToken: "fixture-token" }).success).toBe(false);
    expect(ConnectorToolSpec.safeParse({ ...tool, fixed: { ...tool.fixed, url: "https://x.test" } }).success).toBe(
      false,
    );
    const odoo = {
      ...tool,
      connector: "odoo",
      action: "search_records",
      fixed: { model: "res.partner", fields: ["name", "phone"], searchFields: ["name"] },
    };
    expect(ConnectorToolSpec.parse(odoo).fixed).toMatchObject({ model: "res.partner" });
    expect(ConnectorToolSpec.safeParse({ ...odoo, fixed: { ...odoo.fixed, model: "res.partner; drop" } }).success).toBe(
      false,
    );
    expect(ConnectorToolSpec.safeParse({ ...odoo, action: "append_row" }).success).toBe(false);
  });

  test("an appearance is optional, defaults its parts and accepts only the fixed icons and colours", () => {
    expect(AgentSpec.parse(full).appearance).toBeUndefined();
    expect(AgentSpec.parse({ ...full, appearance: {} }).appearance).toEqual({ icon: "robot", color: "ai" });
    expect(AgentSpec.parse({ ...full, appearance: { icon: "graduation-cap", color: "logic" } }).appearance).toEqual({
      icon: "graduation-cap",
      color: "logic",
    });
    expect(AgentSpec.safeParse({ ...full, appearance: { icon: "https://x.example/a.png" } }).success).toBe(false);
    expect(AgentSpec.safeParse({ ...full, appearance: { color: "#ff00ff" } }).success).toBe(false);
  });

  test("a knowledge entry can show page cards without prices (ADR-122)", () => {
    const spec = AgentSpec.parse({ ...full, knowledge: [{ ...full.knowledge[0], cardPrices: false }] });
    expect(spec.knowledge[0]).toMatchObject({ cards: true, cardPrices: false });
    expect(AgentSpec.safeParse({ ...full, knowledge: [{ ...full.knowledge[0], cardPrices: "no" }] }).success).toBe(
      false,
    );
  });

  test("keeps Arabic and mixed-direction text as written", () => {
    const spec = AgentSpec.parse({
      ...full,
      greeting: "أهلاً! Welcome to Engineering 101 👋",
      starters: ["عندكم كورس Revit؟"],
    });
    expect(spec.greeting).toBe("أهلاً! Welcome to Engineering 101 👋");
    expect(spec.starters).toEqual(["عندكم كورس Revit؟"]);
  });

  test.each([
    ["a tool name the model cannot call", { tools: [{ ...full.tools[2], name: "Talk To Human" }] }, "tools.0.name"],
    ["two tools with one name", { tools: [full.tools[2], full.tools[2]] }, "tools.1.name"],
    [
      "a tool named like a knowledge search",
      { tools: [{ ...full.tools[2], name: "search_courses" }], subagents: [] },
      "tools.0.name",
    ],
    [
      "a sub-agent using an undeclared tool",
      { subagents: [{ ...full.subagents[0], tools: ["send_email"] }] },
      "subagents.0.tools.0",
    ],
    [
      "a sub-agent using a tool that needs approval",
      { subagents: [{ ...full.subagents[0], tools: ["create_lead"] }] },
      "subagents.0.tools.0",
    ],
    [
      "a sub-agent using undeclared knowledge",
      { subagents: [{ ...full.subagents[0], knowledge: ["faq"] }] },
      "subagents.0.knowledge.0",
    ],
    ["a plain-http address", { tools: [{ ...full.tools[1], url: "http://crm.example.com" }] }, "tools.0.url"],
    [
      "an input schema outside the subset",
      { tools: [{ ...full.tools[1], input: { type: "object", oneOf: [] } }] },
      "tools.0.input",
    ],
    [
      "an input schema that is not an object",
      { tools: [{ ...full.tools[1], input: { type: "string" } }] },
      "tools.0.input",
    ],
    [
      "a secret written as a value name",
      { tools: [{ ...full.tools[1], headers: { Authorization: { secret: "crm token" } } }] },
      "tools.0.headers.Authorization",
    ],
    [
      "an MCP server with no allowed tools",
      {
        tools: [
          { kind: "mcp", name: "docs", description: "Company docs server.", url: "https://mcp.example.com", allow: [] },
        ],
      },
      "tools.0.allow",
    ],
    [
      "the same knowledge base twice",
      { knowledge: [full.knowledge[0], { ...full.knowledge[0], name: "faq" }] },
      "knowledge.1.kbId",
    ],
    ["a model step budget of zero", { limits: { modelCalls: 0 } }, "limits.modelCalls"],
    ["a spec version from the future", { specVersion: 2 }, "specVersion"],
    ["instructions that say nothing", { instructions: "Be nice" }, "instructions"],
  ])("rejects %s", (_name, change, path) => {
    const result = AgentSpec.safeParse({ ...full, ...change });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path.join(".")) ?? [];
    expect(paths.some((p) => p.startsWith(path))).toBe(true);
  });
});

describe("AgentRunEvent", () => {
  test("parses every event a run emits", () => {
    const at = "2026-12-10T10:00:00.000Z";
    const events = [
      { type: "run_started", at, turnId: newId("turn"), conversationId: newId("conv"), botId: newId("bot") },
      { type: "step_started", at, stepId: "s1", agent: "main", model: "gpt-6.1-terra" },
      { type: "token", stepId: "s1", agent: "main", text: "أهلاً" },
      { type: "tool_started", at, callId: "c1", agent: "main", tool: "search_courses", input: '{"query":"Revit"}' },
      {
        type: "tool_finished",
        at,
        callId: "c1",
        agent: "main",
        tool: "search_courses",
        ms: 420,
        ok: true,
        output: "3 passages",
      },
      { type: "retrieval", at, agent: "main", knowledge: "courses", query: "Revit", hits: 3, ms: 380 },
      { type: "approval_required", at, actions: [{ callId: "c2", tool: "create_lead", input: "{}" }] },
      {
        type: "step_finished",
        at,
        stepId: "s1",
        agent: "main",
        model: "gpt-6.1-terra",
        ms: 2100,
        tokens: {},
        toolCalls: 1,
      },
      { type: "message", at, text: "تمام" },
      { type: "run_finished", at, ms: 3000, status: "completed", tokens: { input: 900, output: 40 } },
    ];
    for (const e of events) expect(AgentRunEvent.parse(e).type).toBe(e.type);
  });

  test("rejects an unknown status", () => {
    expect(
      AgentRunEvent.safeParse({ type: "run_finished", at: "2026-12-10T10:00:00.000Z", ms: 1, status: "ok", tokens: {} })
        .success,
    ).toBe(false);
  });
});

describe("the CRM tool (ADR-115 §5)", () => {
  const withCrm = (tool: Record<string, unknown>, more: Record<string, unknown>[] = []) =>
    AgentSpec.safeParse({
      ...full,
      subagents: [],
      tests: [],
      tools: [{ kind: "crm", name: "crm", description: "Keeps the sales record of this customer.", ...tool }, ...more],
    });

  test("has every action unless the builder narrows it", () => {
    const all = withCrm({});
    expect(all.success && all.data.tools[0]).toMatchObject({
      kind: "crm",
      approval: "never",
      actions: ["find_deals", "create_deal", "move_stage", "set_next_step", "add_note", "create_task"],
    });
    const narrow = withCrm({ actions: ["find_deals", "add_note"] });
    expect(narrow.success && narrow.data.tools[0]).toMatchObject({ actions: ["find_deals", "add_note"] });
  });

  test("refuses no actions, an unknown action, and win or lose", () => {
    expect(withCrm({ actions: [] }).success).toBe(false);
    expect(withCrm({ actions: ["win_deal"] }).success).toBe(false);
    expect(withCrm({ actions: ["lose_deal"] }).success).toBe(false);
    // A contact is never part of the spec: it is the conversation's, and an extra key is dropped.
    const extra = withCrm({ contactId: "ct_x" });
    expect(extra.success && "contactId" in (extra.data.tools[0] as object)).toBe(false);
  });

  test("claims the expanded names, so no other tool can take one", () => {
    const clash = withCrm({}, [
      { kind: "handoff", name: "crm_add_note", description: "Passes the chat to a person when asked." },
    ]);
    expect(clash.success).toBe(false);
    expect(!clash.success && clash.error.issues[0]?.message).toContain("crm_add_note");
  });

  test("its approval setting reaches approvalTools like any tool's", () => {
    const parsed = withCrm({ approval: "always" });
    expect(parsed.success && approvalTools(parsed.data)).toEqual(["crm"]);
  });
});

/**
 * ADR-128 §D and step 2: a tool that can act outside Wakeel starts out asking the customer to
 * confirm; a tool that only reads, or writes the customer's own record, does not. An explicit value always wins,
 * so agents saved before the change keep what they had.
 */
describe("approval defaults (ADR-128)", () => {
  const base = { name: "probe", description: "A tool used in these tests." };
  const http = (method: string, extra: Record<string, unknown> = {}) =>
    ToolSpec.parse({ ...base, kind: "http", method, url: "https://api.example.com/x", ...extra });

  test.each([
    ["GET", "never"],
    ["POST", "confirm"],
    ["PUT", "confirm"],
    ["PATCH", "confirm"],
    ["DELETE", "confirm"],
  ])("an HTTP %s tool defaults to %s", (method, expected) => {
    expect(http(method).approval).toBe(expected);
  });

  test("an MCP server defaults to confirm: its tools may change anything", () => {
    const tool = ToolSpec.parse({ ...base, kind: "mcp", url: "https://mcp.example.com/sse", allow: ["lookup"] });
    expect(tool.approval).toBe("confirm");
  });

  test("a code tool needs approval only when it reaches the network", () => {
    const pure = ToolSpec.parse({ ...base, kind: "code", source: "return { ok: input.value > 0 };" });
    const network = ToolSpec.parse({
      ...base,
      kind: "code",
      source: 'const r = await fetch("https://api.example.com/x", { method: "POST" });\nreturn r.json();',
    });
    expect(pure.approval).toBe("never");
    expect(network.approval).toBe("confirm");
  });

  test("CRM and table writes bound to the customer's own record stay never (ADR-115)", () => {
    const crm = ToolSpec.parse({ ...base, kind: "crm" });
    const table = ToolSpec.parse({ ...base, kind: "table", tableId, access: "read_write" });
    expect(crm.approval).toBe("never");
    expect(table.approval).toBe("never");
  });

  test("an explicit value is kept either way, so saved agents do not change", () => {
    expect(http("POST", { approval: "never" }).approval).toBe("never");
    expect(http("GET", { approval: "always" }).approval).toBe("always");
    const mcp = ToolSpec.parse({
      ...base,
      kind: "mcp",
      url: "https://mcp.example.com/sse",
      allow: ["lookup"],
      approval: "never",
    });
    expect(mcp.approval).toBe("never");
  });

  test("a person's approval and the customer's confirmation are both kept when chosen", () => {
    expect(http("POST", { approval: "always" }).approval).toBe("always");
    expect(http("GET", { approval: "confirm", confirmText: "أأرسل طلبك الآن؟" })).toMatchObject({
      approval: "confirm",
      confirmText: "أأرسل طلبك الآن؟",
    });
    expect(
      ToolSpec.safeParse({ ...base, kind: "http", method: "POST", url: "https://x.test/a", confirmText: "x" }).success,
    ).toBe(false);
  });

  test("defaultApproval says the same thing the schema fills in", () => {
    expect(defaultApproval({ kind: "http", method: "POST" })).toBe("confirm");
    expect(defaultApproval({ kind: "http", method: "GET" })).toBe("never");
    expect(defaultApproval({ kind: "mcp" })).toBe("confirm");
    expect(defaultApproval({ kind: "code", source: "return fetch(u)" })).toBe("confirm");
    expect(defaultApproval({ kind: "code", source: "return 1" })).toBe("never");
    expect(defaultApproval({ kind: "crm" })).toBe("never");
    expect(defaultApproval({ kind: "handoff" })).toBe("never");
  });
});

/** ADR-128 §E: Publish lists every tool that can change something and runs with nobody confirming. */
describe("tools that act without anyone confirming (ADR-128 §E)", () => {
  let n = 0;
  const tool = (t: Record<string, unknown>) =>
    ToolSpec.parse({ name: `tool_${++n}`, description: "A tool used in these tests.", ...t });
  const names = (tools: ToolSpec[]) => unconfirmedWriteTools({ tools }).map((x) => x.kind);

  test("lists writes set to never, of every kind that can write", () => {
    const listed = names([
      tool({ kind: "http", method: "POST", url: "https://api.example.com/x", approval: "never" }),
      tool({ kind: "mcp", url: "https://mcp.example.com/sse", allow: ["lookup"], approval: "never" }),
      tool({ kind: "code", source: "return await fetch(u)", approval: "never" }),
      tool({ kind: "table", tableId, access: "read_write" }),
      tool({ kind: "crm" }),
    ]);
    expect(listed).toEqual(["http", "mcp", "code", "table", "crm"]);
  });

  test("leaves out reads, approved writes, hand-over and computing code", () => {
    const listed = names([
      tool({ kind: "http", method: "GET", url: "https://api.example.com/x" }),
      tool({ kind: "http", method: "POST", url: "https://api.example.com/y" }),
      tool({ kind: "table", tableId, access: "read" }),
      tool({ kind: "crm", actions: ["find_deals"] }),
      tool({ kind: "code", source: "return 1" }),
      tool({ kind: "handoff" }),
    ]);
    expect(listed).toEqual([]);
  });

  test("a connector counts only for an action that changes the customer's system", () => {
    // Only kind, action and approval matter here; a full connector card needs fields per action.
    const card = (action: string, approval: string) =>
      ({ kind: "connector", name: `odoo_${action}`, connector: "odoo", action, approval }) as unknown as ToolSpec;
    expect(names([card("create_record", "never"), card("search_records", "never")])).toEqual(["connector"]);
    expect(names([card("create_record", "always")])).toEqual([]);
  });
});
