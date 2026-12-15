import { AgentSpec, newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { lineCounts, specChanges } from "./versions-model";

const courses = { kbId: newId("kb"), name: "courses", description: "Course outlines and prices." };

const base = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "Answer questions about the courses.\nNever quote a price you did not find.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [courses],
  tools: [{ kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person.", approval: "never" }],
  starters: ["عندكم Revit؟"],
});

describe("specChanges", () => {
  test("an identical spec has no changes, whatever its key order", () => {
    const reordered = AgentSpec.parse(JSON.parse(JSON.stringify({ ...base, model: { ...base.model } })));
    expect(specChanges(base, reordered)).toEqual([]);
  });

  test("reads in the spec's order: name, instructions with line counts, then model and lists", () => {
    const next = AgentSpec.parse({
      ...base,
      name: "مساعد الكورسات",
      instructions: "Answer questions about the courses.\nReply in the user's dialect.\nOffer a call.",
      model: { ...base.model, id: "claude-haiku-5-5" },
      knowledge: [],
      tools: [
        { ...base.tools[0], description: "Passes the chat to a sales person." },
        {
          kind: "code",
          name: "calculate",
          description: "Computes a price with the discount.",
          approval: "never",
          source: "return input;",
          input: { type: "object", properties: {} },
        },
      ],
      starters: ["عندكم Revit؟", "What does AutoCAD cost?"],
    });
    expect(specChanges(base, next)).toEqual([
      { field: "name", kind: "changed" },
      { field: "instructions", kind: "changed", added: 2, removed: 1 },
      { field: "model", kind: "changed" },
      { field: "knowledge", kind: "removed", item: "courses" },
      { field: "tools", kind: "changed", item: "talk_to_human" },
      { field: "tools", kind: "added", item: "calculate" },
      { field: "starters", kind: "added", item: "What does AutoCAD cost?" },
    ]);
  });

  test("a new greeting is one change", () => {
    const next = AgentSpec.parse({ ...base, greeting: "أهلاً بيك" });
    expect(specChanges(base, next)).toEqual([{ field: "greeting", kind: "changed" }]);
  });
});

describe("lineCounts", () => {
  test("counts repeated lines and ignores blank lines and indentation", () => {
    expect(lineCounts("a\nb\nb\n\n", "  a\nb\nc\nc")).toEqual({ added: 2, removed: 1 });
  });

  test("Arabic lines compare as text", () => {
    expect(lineCounts("لا تذكر سعرًا\nرد بلهجة العميل", "رد بلهجة العميل")).toEqual({ added: 0, removed: 1 });
  });
});
