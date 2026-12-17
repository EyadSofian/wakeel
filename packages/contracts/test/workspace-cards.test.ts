import { describe, expect, it } from "vitest";
import {
  AgentSpec,
  cardInputSchema,
  type HttpToolSpec,
  importableAgentSpec,
  newId,
  WorkspaceCardDefinition,
  WorkspaceCardTest,
  WorkspaceCardTool,
} from "../src";

const tool = {
  kind: "http",
  name: "course_lookup",
  description: "Find a course in the workspace catalogue",
  method: "GET",
  url: "https://catalogue.example.com/courses",
  input: {
    type: "object",
    required: ["catalogue", "query"],
    properties: { catalogue: { type: "string" }, query: { type: "string" } },
  },
} satisfies Partial<HttpToolSpec>;
const output = { type: "object", required: ["name"], properties: { name: { type: "string" } } };
const definition = {
  label: "البحث في Catalogue",
  tool,
  output,
  settings: ["catalogue"],
};

describe("workspace cards", () => {
  it("validates fixture input and output on both ends of the card", () => {
    const result = { definition, input: { catalogue: "EN", query: "دورة BIM" }, result: { name: "أساسيات BIM" } };
    expect(WorkspaceCardTest.safeParse(result).success).toBe(true);
    expect(WorkspaceCardTest.safeParse({ ...result, input: { catalogue: "EN" } }).success).toBe(false);
    expect(WorkspaceCardTest.safeParse({ ...result, result: { name: 20 } }).success).toBe(false);
  });

  it("requires a declared scalar setting and a secret reference rather than a raw header", () => {
    expect(WorkspaceCardDefinition.safeParse({ ...definition, settings: ["missing"] }).success).toBe(false);
    expect(
      WorkspaceCardDefinition.safeParse({ ...definition, tool: { ...tool, headers: { Authorization: "raw" } } })
        .success,
    ).toBe(false);
  });

  it("requires write approval and exactly one pinned MCP tool", () => {
    expect(
      WorkspaceCardDefinition.safeParse({
        ...definition,
        tool: { ...tool, method: "POST" },
      }).success,
    ).toBe(false);
    expect(
      WorkspaceCardDefinition.safeParse({
        ...definition,
        settings: [],
        tool: { ...tool, kind: "mcp", approval: "always", allow: ["search"] },
      }).success,
    ).toBe(false);
  });

  it("removes configured fields from the model schema and requires configured values to match", () => {
    const card = {
      id: newId("wcard"),
      version: 1,
      label: definition.label,
      output,
      settings: ["catalogue"],
      values: { catalogue: "AR" },
    };
    expect(WorkspaceCardTool.safeParse({ ...tool, card }).success).toBe(true);
    expect(WorkspaceCardTool.safeParse({ ...tool, card: { ...card, values: { catalogue: 3 } } }).success).toBe(false);
    expect(cardInputSchema(tool.input, card.settings)).toEqual({
      type: "object",
      required: ["query"],
      properties: { query: { type: "string" } },
    });
  });
});

it("reports workspace cards as scoped references in agent imports", () => {
  const version = {
    id: newId("wcard"),
    version: 1,
    label: definition.label,
    output,
    settings: ["catalogue"],
    values: { catalogue: "AR" },
  };
  const spec = AgentSpec.parse({
    specVersion: 1,
    name: "Course assistant",
    model: { id: "test" },
    instructions: "Help students find the right engineering course.",
    tools: [{ ...tool, card: version }],
  });
  const imported = importableAgentSpec(spec);
  expect(imported.spec.tools).toEqual([]);
  expect(imported.dropped).toEqual([{ kind: "workspace_card", name: definition.label }]);
});
