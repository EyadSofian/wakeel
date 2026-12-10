import { AgentSpec, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import {
  addKnowledge,
  addSubagent,
  freeName,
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
  test("draws the agent, its knowledge, tools and specialists, with an edge for every use", () => {
    const { nodes, edges } = specToGraph(base);
    expect(nodes.map((n) => [n.id, n.category, n.kindLabel])).toEqual([
      ["agent", "ai", "Agent"],
      ["knowledge:courses", "trigger", "Knowledge · searched first"],
      ["tool:talk_to_human", "human", "Hand over"],
      ["subagent:advisor", "logic", "Specialist"],
    ]);
    expect(nodes.find((n) => n.id === "tool:talk_to_human")?.approval).toBe(true);
    expect(edges.map((e) => e.id)).toEqual([
      "agent->knowledge:courses",
      "agent->tool:talk_to_human",
      "agent->subagent:advisor",
      "subagent:advisor->knowledge:courses",
    ]);
    // Knowledge on one side, tools on the other, specialists below.
    const at = Object.fromEntries(nodes.map((n) => [n.id, n]));
    expect(at["knowledge:courses"]?.x).toBeLessThan(0);
    expect(at["tool:talk_to_human"]?.x).toBeGreaterThan(0);
    expect(at["subagent:advisor"]?.y).toBeGreaterThan(0);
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
