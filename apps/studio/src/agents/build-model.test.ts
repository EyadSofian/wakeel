import { AgentSpec, type ModelSummary, newId } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { capabilities, partsOf, planModels, savedAgo, setSearchFirst } from "./build-model";

const kb = (name: string, autoRetrieve = false) => ({
  kbId: newId("kb"),
  name,
  description: "Course outlines and prices.",
  autoRetrieve,
});

const base = AgentSpec.parse({
  specVersion: 1,
  name: "مساعد المبيعات",
  instructions: "Answer questions about the courses from the knowledge base.",
  model: { id: "gpt-6.1-terra" },
  knowledge: [kb("courses", true), kb("faq")],
  tools: [
    { kind: "handoff", name: "talk_to_human", description: "Passes the chat to a person.", approval: "never" },
    {
      kind: "code",
      name: "calculate",
      description: "Computes a price with the discount.",
      approval: "never",
      source: "return input;",
      input: { type: "object", properties: {} },
    },
  ],
});

describe("savedAgo", () => {
  test.each([
    [undefined, "Saved"],
    [0, "Saved just now"],
    [59_000, "Saved just now"],
    [60_000, "Saved 1 min ago"],
    [5 * 60_000 + 10_000, "Saved 5 min ago"],
    [60 * 60_000, "Saved 1 h ago"],
    [3 * 60 * 60_000, "Saved 3 h ago"],
  ])("%s ms ago → %s", (ago, label) => {
    const now = 10_000_000;
    expect(savedAgo(ago === undefined ? undefined : now - ago, now)).toBe(label);
  });
});

describe("capabilities", () => {
  test("knowledge is on when any knowledge is searched first; tools count; memory is always on", () => {
    expect(capabilities(base)).toEqual({
      searchFirst: "on",
      knowledgeCount: 2,
      toolCount: 2,
      memory: "always",
    });
  });

  test("knowledge cannot be switched on without knowledge", () => {
    expect(capabilities({ ...base, knowledge: [] }).searchFirst).toBe("unavailable");
  });

  test("switching search-first on searches every knowledge base first, off none", () => {
    const off = AgentSpec.parse(setSearchFirst(base, false));
    expect(off.knowledge.map((k) => k.autoRetrieve)).toEqual([false, false]);
    expect(capabilities(off).searchFirst).toBe("off");
    const on = AgentSpec.parse(setSearchFirst(off, true));
    expect(on.knowledge.map((k) => k.autoRetrieve)).toEqual([true, true]);
  });
});

describe("planModels", () => {
  const m = (id: string, over: Partial<ModelSummary> = {}): ModelSummary => ({
    id,
    provider: "anthropic",
    kind: "chat",
    contextWindow: 1,
    capabilities: { vision: false, caching: false, structuredOutput: false },
    autonomy: "untested",
    prices: null,
    tier: "standard",
    available: true,
    inPlan: true,
    keySet: true,
    ...over,
  });
  const all = [
    m("haiku"),
    m("sol", { available: false }),
    m("opus", { inPlan: false, tier: "premium" }),
    m("rerank", { kind: "rerank" }),
  ];

  test("lists only chat models in the plan, unavailable ones disabled with the reason", () => {
    expect(planModels(all, "haiku")).toEqual([
      { model: all[0], disabled: undefined },
      { model: all[1], disabled: "not available right now" },
    ]);
  });

  test("keeps the chosen model even when it left the plan, so the select shows it", () => {
    expect(planModels(all, "opus").map((o) => [o.model.id, o.disabled])).toEqual([
      ["haiku", undefined],
      ["sol", "not available right now"],
      ["opus", "Agency plan"],
    ]);
  });
});

describe("partsOf", () => {
  test("lists the agent's tools and knowledge for the canvas list tabs", () => {
    expect(partsOf(base, "tools").map((p) => [p.title, p.kindLabel])).toEqual([
      ["talk_to_human", "Hand over"],
      ["calculate", "Code tool"],
    ]);
    expect(partsOf(base, "knowledge").map((p) => p.title)).toEqual(["courses", "faq"]);
  });
});

describe("rowLayout", () => {
  test("puts the agent on top and up to three parts in a centred row under it", async () => {
    const { rowLayout, NODE_STEP } = await import("./build-model");
    const at = rowLayout(3);
    expect(at.main).toEqual({ x: 0, y: 0 });
    expect(at.parts.map((p) => p.x)).toEqual([-NODE_STEP, 0, NODE_STEP]);
    expect(new Set(at.parts.map((p) => p.y)).size).toBe(1);
    expect(at.parts[0]?.y).toBeGreaterThan(0);
  });

  test("starts a second row after three parts", async () => {
    const { rowLayout } = await import("./build-model");
    const at = rowLayout(5);
    expect(new Set(at.parts.map((p) => p.y)).size).toBe(2);
    expect(at.parts.slice(3).map((p) => p.x)).toEqual(rowLayout(2).parts.map((p) => p.x));
  });
});

describe("cardsPerRow", () => {
  test.each([
    [440, 2],
    [600, 2],
    [872, 3],
    [1400, 3],
  ])("a %d px canvas at 90 %% holds %d cards a row", async (width, n) => {
    const { cardsPerRow } = await import("./build-model");
    expect(cardsPerRow(width, 0.9)).toBe(n);
  });

  test("rowLayout takes the row size it is given", async () => {
    const { rowLayout, NODE_STEP } = await import("./build-model");
    const at = rowLayout(4, 2);
    expect(new Set(at.parts.map((p) => p.y)).size).toBe(2);
    expect(at.parts.slice(0, 2).map((p) => p.x)).toEqual([-NODE_STEP / 2, NODE_STEP / 2]);
  });
});
