import { AgentSpec, newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import {
  addKnowledge,
  addSubagent,
  freeName,
  newMcpTool,
  newTableTool,
  newTool,
  removeSelection,
  renameReference,
  specIssues,
  specToGraph,
} from "./model";

const base = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "Answer questions about the courses from the knowledge base.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [{ kbId: newId("kb"), name: "courses", description: "Course outlines and prices.", autoRetrieve: true }],
  tools: [
    {
      kind: "handoff",
      name: "talk_to_human",
      description: "Passes the chat to a person when asked.",
      approval: "always",
    },
  ],
  subagents: [
    {
      name: "advisor",
      description: "Recommends a course for a goal.",
      instructions: "Compare courses and recommend one with reasons.",
      knowledge: ["courses"],
    },
  ],
});

describe("specToGraph", () => {
  test("draws the agent on top and a column each for specialists, tools and knowledge under it", () => {
    const { nodes, edges, add } = specToGraph(base);
    expect(nodes.map((n) => [n.id, n.category])).toEqual([
      ["agent", "ai"],
      ["subagent:advisor", "logic"],
      ["tool:talk_to_human", "human"],
      ["knowledge:courses", "trigger"],
    ]);
    expect(nodes.map((n) => n.kindLabelKey)).toEqual([
      "build.kind.mainAgent",
      "build.kind.specialist",
      "build.kind.handoff",
      "build.kind.knowledgeFirst",
    ]);
    expect(nodes.find((n) => n.id === "tool:talk_to_human")?.approval).toBe(true);
    expect(nodes.find((n) => n.id === "subagent:advisor")?.uses).toEqual(["courses"]);
    expect(edges.map((e) => e.id)).toEqual([
      "agent->subagent:advisor",
      "agent->tool:talk_to_human",
      "agent->knowledge:courses",
    ]);
    // Below the agent, columns left to right, the Add column last, all centred on the agent.
    const parts = nodes.slice(1);
    expect(parts.every((n) => n.y > 0)).toBe(true);
    expect(parts.map((n) => n.x)).toEqual([...parts.map((n) => n.x)].sort((a, b) => a - b));
    expect(add.x).toBeGreaterThan(parts.at(-1)?.x ?? 0);
    expect((parts[0]?.x ?? 0) + add.x).toBe(0);
  });

  test("several tools stack in one column", () => {
    const spec = AgentSpec.parse({
      ...base,
      subagents: [],
      knowledge: [],
      tools: [...base.tools, newTool(base, "code")],
    });
    const tools = specToGraph(spec).nodes.filter((n) => n.selection.kind === "tool");
    expect(new Set(tools.map((n) => n.x)).size).toBe(1);
    expect(tools[1]?.y).toBeGreaterThan(tools[0]?.y ?? 0);
  });
});

describe("edits", () => {
  test("new things get free names and valid defaults", () => {
    expect(freeName(base, "advisor")).toBe("advisor_2");
    expect(freeName(base, "search_courses")).toBe("search_courses_2");
    const withTools = {
      ...base,
      tools: [
        ...base.tools,
        newTool(base, "http"),
        newTool(base, "code"),
        newTableTool(base, { id: newId("tbl"), name: "Prices" }),
      ],
    };
    // The HTTP tool needs its address before it validates; everything else is valid at once.
    expect(specIssues(withTools).map((i) => i.path)).toEqual(["tools.1.url"]);
    expect(specIssues({ ...withTools, tools: withTools.tools.filter((t) => t.kind !== "http") })).toEqual([]);
    expect(specIssues(addSubagent(base))).toEqual([]);
    const more = addKnowledge(base, { id: newId("kb"), name: "سياسات الاسترجاع" });
    expect(specIssues(more)).toEqual([]);
    expect(more.knowledge?.at(-1)).toMatchObject({ name: "knowledge", autoRetrieve: false });
  });

  test("removing or renaming keeps specialists consistent", () => {
    const noKb = AgentSpec.parse(removeSelection(base, { kind: "knowledge", name: "courses" }));
    expect(noKb.knowledge).toEqual([]);
    expect(noKb.subagents[0]?.knowledge).toEqual([]);
    const renamed = renameReference(
      { ...base, knowledge: [{ ...base.knowledge[0], name: "catalogue" } as never] },
      "knowledge",
      "courses",
      "catalogue",
    );
    expect(specIssues(renamed)).toEqual([]);
    expect(removeSelection(base, { kind: "agent" })).toBe(base);
    expect(AgentSpec.parse(removeSelection(base, { kind: "subagent", name: "advisor" })).subagents).toEqual([]);
    expect(AgentSpec.parse(removeSelection(base, { kind: "tool", name: "talk_to_human" })).tools).toEqual([]);
  });
});

describe("approval on a new tool (ADR-128)", () => {
  test("a new service call reads (GET), so it starts without approval", () => {
    expect(newTool(base, "http")).toMatchObject({ method: "GET", approval: "never" });
  });

  test("a new MCP server starts with the customer confirming: its tools may change anything", () => {
    expect(newMcpTool(base).approval).toBe("confirm");
  });

  test("a new function and a hand-over start without approval", () => {
    expect(newTool(base, "code").approval).toBe("never");
    expect(newTool(base, "handoff").approval).toBe("never");
    expect(newTool(base, "crm").approval).toBe("never");
  });
});
