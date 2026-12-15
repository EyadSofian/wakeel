import { describe, expect, test } from "vitest";
import { McpToolsRequest, McpToolsResponse } from "../src/agent-mcp";
import { AgentSpec, agentSecrets, McpToolSpec, mcpToolName } from "../src/agent-spec";

/** ADR-109: an MCP server on an agent, with the tools the builder ticked pinned in the spec. */

const HASH = "a".repeat(64);
const pin = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  description: `Reads ${name} from the Insights Hub.`,
  inputSchema: { type: "object", properties: { period: { type: "string", enum: ["today", "this_month"] } } },
  hash: HASH,
  ...extra,
});

const insights = {
  kind: "mcp",
  name: "insights",
  description: "Engosoft's marketing and sales figures (Insights Hub).",
  url: "https://insights.example.com/mcp",
  headers: { Authorization: { secret: "INSIGHTS_TOKEN" }, "X-Client": "wakeelk" },
  allow: ["insights_read", "insights_list_surfaces"],
  pinned: [pin("insights_read"), pin("insights_list_surfaces")],
};

const spec = (tools: unknown[]) => ({
  specVersion: 1,
  name: "مساعد",
  instructions: "أنت مساعد موظفي الشركة. أجب من الأدوات فقط ولا تخترع أرقامًا.",
  model: { id: "gpt-6.1-terra" },
  tools,
});

const issuePaths = (input: unknown) => {
  const result = AgentSpec.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => i.path.join("."));
};

describe("McpToolSpec", () => {
  test("parses a server with headers and pins, and fills the result and time limits", () => {
    const tool = McpToolSpec.parse(insights);
    expect(tool.resultChars).toBe(6000);
    expect(tool.timeoutMs).toBe(10_000);
    expect(tool.pinned.map((p) => p.name)).toEqual(["insights_read", "insights_list_surfaces"]);
    expect(tool.headers["X-Client"]).toBe("wakeelk");
  });

  test("a spec written before pinning (bearer auth, no pins, no headers) still parses", () => {
    const old = {
      kind: "mcp",
      name: "docs",
      description: "Company docs server.",
      url: "https://mcp.example.com",
      auth: { secret: "DOCS_TOKEN" },
      allow: ["search"],
    };
    const tool = McpToolSpec.parse(old);
    expect(tool.pinned).toEqual([]);
    expect(tool.headers).toEqual({});
    expect(AgentSpec.safeParse(spec([old])).success).toBe(true);
  });

  test.each([
    [
      "a pin for a tool that is not allowed",
      { pinned: [pin("insights_read"), pin("insights_refresh_data")] },
      "tools.0.pinned.1.name",
    ],
    ["the same tool pinned twice", { pinned: [pin("insights_read"), pin("insights_read")] }, "tools.0.pinned.1.name"],
    ["a hash that is not SHA-256 hex", { pinned: [pin("insights_read", { hash: "abc" })] }, "tools.0.pinned.0.hash"],
    [
      "a pinned schema outside the subset",
      { pinned: [pin("insights_read", { inputSchema: { type: "object", oneOf: [] } })] },
      "tools.0.pinned.0.inputSchema",
    ],
    ["a result limit above the model's cap", { resultChars: 50_000 }, "tools.0.resultChars"],
    ["a time limit above egress's ceiling", { timeoutMs: 60_000 }, "tools.0.timeoutMs"],
    ["a plain-http address", { url: "http://insights.example.com/mcp" }, "tools.0.url"],
    ["the same tool allowed twice", { allow: ["insights_read", "insights_read"], pinned: [] }, "tools.0.allow.1"],
  ])("rejects %s", (_name, change, path) => {
    const paths = issuePaths(spec([{ ...insights, ...change }]));
    expect(paths.some((p) => p.startsWith(path))).toBe(true);
  });

  test("a server tool's model-facing name cannot collide with another tool", () => {
    const clash = {
      kind: "http",
      name: "insights_insights_read",
      description: "Reads a report from the hub directly.",
      method: "GET",
      url: "https://insights.example.com/api/read",
    };
    expect(issuePaths(spec([insights, clash]))).toContain("tools.1.name");
  });
});

describe("a slow server tool's own time limit (ADR-109 §1)", () => {
  const slow = (timeoutMs: number, turnSeconds = 240) => ({
    ...spec([{ ...insights, pinned: [pin("insights_read", { timeoutMs }), pin("insights_list_surfaces")] }]),
    limits: { turnSeconds },
  });

  test("a pinned tool may wait up to 180 s when the turn allows it", () => {
    const parsed = AgentSpec.parse(slow(180_000));
    const tool = parsed.tools[0];
    expect(tool?.kind === "mcp" && tool.pinned[0]?.timeoutMs).toBe(180_000);
    expect(tool?.kind === "mcp" && tool.timeoutMs).toBe(10_000);
  });

  test("refuses more than 180 s, and more than the turn's own limit", () => {
    expect(issuePaths(slow(180_001))).toContain("tools.0.pinned.0.timeoutMs");
    expect(issuePaths(slow(150_000, 120))).toContain("tools.0.pinned.0.timeoutMs");
  });
});

describe("an HTTP tool's own time limit (ADR-109 §1, approved for HTTP tools)", () => {
  const http = (timeoutMs: number, turnSeconds = 240) => ({
    ...spec([
      {
        kind: "http",
        name: "creatives_report",
        description: "Builds the creatives report for a period; slow.",
        method: "GET",
        url: "https://insights.example.com/api/ads-creatives",
        timeoutMs,
      },
    ]),
    limits: { turnSeconds },
  });

  test("keeps 10 s by default and may wait up to 180 s when the turn allows it", () => {
    const parsed = AgentSpec.parse({
      ...http(10_000),
      tools: [
        {
          kind: "http",
          name: "creatives_report",
          description: "Builds the creatives report for a period; slow.",
          method: "GET",
          url: "https://insights.example.com/api/ads-creatives",
        },
      ],
    });
    expect(parsed.tools[0]?.kind === "http" && parsed.tools[0].timeoutMs).toBe(10_000);
    expect(AgentSpec.safeParse(http(180_000)).success).toBe(true);
  });

  test("refuses more than 180 s, and a long wait the turn cannot cover", () => {
    expect(issuePaths(http(180_001))).toContain("tools.0.timeoutMs");
    expect(issuePaths(http(150_000, 120))).toContain("tools.0.timeoutMs");
    // The 10 s default never trips the turn rule, even on the shortest turn.
    expect(AgentSpec.safeParse(http(10_000, 10)).success).toBe(true);
  });
});

describe("mcpToolName", () => {
  test("joins the declared name and the server's name, lower snake case, at most 64 characters", () => {
    expect(mcpToolName("insights", "insights_read")).toBe("insights_insights_read");
    expect(mcpToolName("qodo", "HR.Employee-Profile")).toBe("qodo_hr_employee_profile");
    expect(mcpToolName("qodo", "x".repeat(100))).toHaveLength(64);
  });
});

describe("agentSecrets", () => {
  test("lists secrets in MCP headers and bearer auth with the tools that read them", () => {
    const withAuth = {
      ...insights,
      name: "pulse",
      auth: { secret: "PULSE_TOKEN" },
      headers: {},
      pinned: [],
      allow: ["pulse_overview"],
    };
    expect(agentSecrets({ tools: McpToolSpec.array().parse([insights, withAuth]) })).toEqual([
      { name: "INSIGHTS_TOKEN", tools: ["insights"] },
      { name: "PULSE_TOKEN", tools: ["pulse"] },
    ]);
  });
});

describe("Load tools route shapes", () => {
  test("the request takes the address and headers the inspector holds", () => {
    const body = McpToolsRequest.parse({ url: insights.url, headers: insights.headers });
    expect(body.timeoutMs).toBe(10_000);
    expect(McpToolsRequest.safeParse({ url: "http://10.0.0.1/mcp" }).success).toBe(false);
  });

  test("the response is the server and its tools, ready to pin", () => {
    const res = McpToolsResponse.parse({
      server: { name: "insights-hub", version: "2.1.0" },
      tools: [pin("insights_read"), pin("أداة_عربية", { description: "تقرأ الأرقام من لوحة التسويق." })],
    });
    expect(res.tools).toHaveLength(2);
  });
});
