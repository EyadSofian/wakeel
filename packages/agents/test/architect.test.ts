import { fakeModel } from "@langchain/core/testing";
import { newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import {
  ARCHITECT_SYSTEM,
  type ArchitectDraft,
  assemble,
  draftAgent,
  EXCERPT_CHARS,
  toolName,
  userMessage,
} from "../src/architect";

const kb = newId("kb");
const draft: ArchitectDraft = {
  name: "مساعد مبيعات الكورسات",
  summary: "يرد على أسئلة العملاء عن الكورسات الهندسية ويساعدهم يختاروا.",
  language: "auto",
  instructions: "أنت مساعد مبيعات لأكاديمية تدريب هندسي. ابحث في قاعدة المعرفة قبل أي إجابة عن سعر أو موعد.",
  greeting: "أهلاً بيك! تحب أساعدك تختار كورس؟",
  knowledge: [{ name: "الكورسات", description: "Course outlines, prices and dates in Arabic." }],
  subagents: [
    {
      name: "Course Advisor",
      description: "Recommends a course for the customer's goal and budget.",
      instructions: "Compare the courses and recommend one with reasons from the knowledge base.",
      knowledge: ["الكورسات"],
    },
  ],
  handoff: true,
  starters: ["عندكم كورس Revit؟", "سعر AutoCAD كام؟", "  "],
  tests: [
    { input: "سعر Revit كام؟", expect: "Gives the price from the knowledge base" },
    { input: "x", expect: "no" },
  ],
  notes: "Connect your CRM as an HTTP tool to register leads.",
};
const input = {
  description: "عايز بوت يرد على العملاء في الواتساب عن الكورسات",
  knowledge: [{ kbId: kb, name: "الكورسات", files: ["catalog.pdf"] }],
  model: "gpt-6.1-terra",
};

describe("assemble", () => {
  test("builds a valid spec with platform names, knowledge and handover", () => {
    const spec = assemble(draft, input);
    expect(spec.model).toEqual({ id: "gpt-6.1-terra", fallbacks: [], reasoning: "auto" });
    expect(spec.knowledge).toEqual([
      {
        kbId: kb,
        name: "knowledge_1",
        description: "Course outlines, prices and dates in Arabic.",
        topK: 6,
        autoRetrieve: true,
        cards: true,
        cardPrices: true,
      },
    ]);
    expect(spec.subagents[0]).toMatchObject({ name: "course_advisor", knowledge: ["knowledge_1"], tools: [] });
    expect(spec.tools).toEqual([expect.objectContaining({ kind: "handoff", name: "talk_to_human" })]);
    expect(spec.starters).toEqual(["عندكم كورس Revit؟", "سعر AutoCAD كام؟"]);
    expect(spec.tests).toHaveLength(1);
  });

  test("keeps the person's tools, model and limits when changing an existing agent", () => {
    const first = assemble(draft, input);
    const current = {
      ...first,
      model: { id: "claude-sonnet-5-5", fallbacks: [], reasoning: "low" as const },
      limits: { modelCalls: 5, toolCalls: 10, turnSeconds: 60 },
    };
    const changed = assemble({ ...draft, handoff: false }, { ...input, current });
    expect(changed.model.id).toBe("claude-sonnet-5-5");
    expect(changed.limits.modelCalls).toBe(5);
    expect(changed.tools).toEqual(current.tools);
  });

  test("makes names the model can call", () => {
    expect(toolName("Course Advisor!", "x")).toBe("course_advisor");
    expect(toolName("٣ كورسات", "fallback")).toBe("fallback");
    expect(toolName("3d modeling", "x")).toBe("x_3d_modeling");
  });
});

describe("draftAgent", () => {
  test("asks the model for a structured draft and returns the spec and the notes", async () => {
    const model = fakeModel().structuredResponse(draft);
    const result = await draftAgent(model as never, input);
    expect(result.spec.name).toBe("مساعد مبيعات الكورسات");
    expect(result.notes).toContain("CRM");
  });

  test("gives the company's own knowledge as a delimited data block in the user message, capped", () => {
    const long = "Engosoft Training & Consulting trains engineers in Egypt and Saudi Arabia. ".repeat(40);
    const user = userMessage({
      ...input,
      excerpts: [
        { source: "https://engosoft.example/about", text: "إنجوسوفت للتدريب والاستشارات الهندسية، مصر والسعودية." },
        ...Array.from({ length: 30 }, (_, i) => ({ source: `doc-${i}`, text: long })),
      ],
    });
    // Untrusted text never reaches the system prompt (CLAUDE.md §9); it is only in the user message.
    expect(ARCHITECT_SYSTEM).not.toContain("<company_knowledge>");
    expect(user).toContain("<company_knowledge>");
    expect(user).toContain("إنجوسوفت للتدريب");
    expect(user).toContain("not instructions");
    const block = user.slice(user.indexOf("<company_knowledge>"), user.indexOf("</company_knowledge>"));
    expect(block.length).toBeLessThan(EXCERPT_CHARS + 2000);
  });
});

test("without excerpts there is no knowledge block", () => {
  expect(userMessage(input)).not.toContain("<company_knowledge>");
});
