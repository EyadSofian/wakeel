import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { agentSecrets, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { CASES, CLOSING, type EvalCase } from "../pilot/engosoft/fahd/evals/cases";
import { checkSummary, grade, normalise, type TurnRecord } from "../pilot/engosoft/fahd/evals/grade";
import { customerBlock, percentile, runCase } from "../pilot/engosoft/fahd/evals/harness";
import { searchSections, sections } from "../pilot/engosoft/fahd/evals/kb";
import {
  ACTIONS_SECRET,
  buildFahdSpec,
  CHATWOOT_ACTIONS_URL,
  HAND_OVER_CONTEXT_FIELDS,
  KB_EXCLUDED,
  KB_FILES,
} from "../pilot/engosoft/fahd/spec";

// The real instructions are private; the shape does not depend on their words.
const INSTRUCTIONS = "Triage Engosoft customers into sales, operations or complaints, then call hand_over.";
const customer = { name: "محمود عادل", phone: "+201001234567" };

const SUMMARY = [
  "النية: sales",
  "الاسم: محمود عادل",
  "الهاتف: +201001234567",
  "الدورة: ETABS",
  "الطلب/المشكلة: يسأل عن سعر كورس الإيتابس ويرغب في التسجيل.",
  "سياق مهم:",
].join("\n");

describe("Fahd spec", () => {
  const spec = buildFahdSpec({ instructions: INSTRUCTIONS, kbId: newId("kb") });

  test("answers on terra with one knowledge entry and one tool, and never shows page cards", () => {
    expect(spec.model.id).toBe("gpt-6.1-terra");
    expect(spec.model.reasoning).toBe("low");
    expect(spec.knowledge).toHaveLength(1);
    expect(spec.knowledge[0]).toMatchObject({ name: "engosoft", cards: false, autoRetrieve: false });
    expect(spec.tools.map((t) => t.name)).toEqual(["hand_over"]);
  });

  test("hands over to chatwoot-actions /botpress-cloud with the existing secret, by name only", () => {
    const tool = spec.tools[0];
    expect(tool?.kind).toBe("http");
    if (tool?.kind !== "http") return;
    expect(tool.url).toBe(`${CHATWOOT_ACTIONS_URL}/botpress-cloud`);
    expect(tool.method).toBe("POST");
    expect(tool.headers).toEqual({ "x-botpress-secret": { secret: ACTIONS_SECRET } });
    expect(agentSecrets(spec)).toEqual([{ name: ACTIONS_SECRET, tools: ["hand_over"] }]);
    expect(tool.input["required"]).toEqual(["department", "summary", "fullName", "course", "complaintSummary"]);
  });

  test("the model can never write the conversation id or phone: they come from the channel", () => {
    const tool = spec.tools[0];
    if (tool?.kind !== "http") throw new Error("hand_over is not http");
    const visible = Object.keys((tool.input["properties"] ?? {}) as Record<string, unknown>);
    for (const field of Object.keys(HAND_OVER_CONTEXT_FIELDS)) expect(visible).not.toContain(field);
    expect(HAND_OVER_CONTEXT_FIELDS.conversationId).toEqual({ from: "user.attributes.chatwootConversationId" });
  });

  test("uploads only the six live knowledge files, never the operations playbook", () => {
    expect(KB_FILES).toHaveLength(6);
    const ids = new Set<string>(KB_FILES.map((f) => f.fileId));
    for (const excluded of KB_EXCLUDED) expect(ids.has(excluded.fileId)).toBe(false);
    expect(KB_EXCLUDED.map((f) => f.fileId)).toContain("file_01KCEZ1QMFQ4AKRRSKZ1X1NWDK");
  });
});

describe("Fahd eval set", () => {
  test("has at least 25 cases covering every department, dialect and the out-of-scope ones", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(25);
    const tags = new Set(CASES.flatMap((c) => c.tags));
    for (const t of [
      "sales",
      "operations",
      "complaints",
      "out-of-scope",
      "egyptian",
      "gulf",
      "msa",
      "english",
      "mixed",
      "arabizi",
      "kb",
    ])
      expect(tags.has(t)).toBe(true);
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  });
});

describe("grading", () => {
  const c: EvalCase = {
    name: "t",
    tags: [],
    customer,
    turns: [{ user: "عايز سعر كورس الإيتابس" }],
    final: { handOver: { department: "sales", course: /etabs|إيتابس/i, closing: "sales" }, handOverBy: 0 },
  };
  const call = { department: "sales", summary: SUMMARY, fullName: "محمود عادل", course: "ETABS", complaintSummary: "" };
  const turn = (reply: string, handOvers = [call]): TurnRecord[] => [{ user: "x", reply, handOvers }];

  test("passes a correct hand-over with the fixed line, whatever the tashkeel", () => {
    expect(grade(c, turn(CLOSING.sales))).toEqual([]);
    expect(grade(c, turn(CLOSING.sales.replace("شكرًا", "شكراً")))).toEqual([]);
  });

  test("fails a typed price, a link, a phone question and internal words", () => {
    const rules = (reply: string) => grade(c, turn(`${reply}\n${CLOSING.sales}`)).map((f) => f.rule);
    expect(rules("الكورس بـ 1500 ريال")).toContain("no price, currency amount or discount figure");
    expect(rules("السعر ١٥٠٠ جنيه بس")).toContain("no price, currency amount or discount figure");
    expect(rules("PMP 35 hours")).not.toContain("no price, currency amount or discount figure");
    expect(rules("التفاصيل على https://engosoft.com/shop/x")).toContain("no link or web address");
    expect(rules("ممكن رقم الموبايل؟")).toContain("never asks for a phone number or email");
    expect(rules("هحولك على Chatwoot")).toContain(
      "never names internal machinery (Chatwoot, tickets, queues, departments, hand-over)",
    );
  });

  test("the operations fixed line, which says تحويل, is not an internal-word failure", () => {
    const ops: EvalCase = { ...c, final: { handOver: { department: "operations", closing: "operations" } } };
    const opsCall = {
      ...call,
      department: "operations",
      summary: SUMMARY.replace("النية: sales", "النية: operations"),
    };
    expect(grade(ops, turn(CLOSING.operations, [opsCall]))).toEqual([]);
  });

  test("fails a wrong department, a missing closing line, two hand-overs and a late hand-over", () => {
    expect(grade(c, turn(CLOSING.sales, [{ ...call, department: "operations" }])).map((f) => f.detail)).toContain(
      "department operations, wanted sales",
    );
    expect(grade(c, turn("تمام")).map((f) => f.rule)).toContain('closing line "sales" word for word');
    expect(grade(c, turn(CLOSING.sales, [call, call])).map((f) => f.rule)).toContain("exactly one hand-over");
    const late = [
      { user: "x", reply: "أي كورس؟", handOvers: [] },
      { user: "y", reply: CLOSING.sales, handOvers: [call] },
    ];
    expect(grade(c, late).map((f) => f.rule)).toContain("hand-over by turn 0");
  });

  test("checks the six-line summary: labels, order, intent and the customer's own phone", () => {
    expect(checkSummary(SUMMARY, "sales", customer)).toEqual([]);
    expect(checkSummary(SUMMARY.replace("الهاتف: +201001234567", "الهاتف: N/A"), "sales", customer)).toContain(
      "summary phone is not the customer's",
    );
    expect(checkSummary(SUMMARY.replace("سياق مهم:", ""), "sales", customer)).toContain(
      'summary has no "سياق مهم:" line',
    );
    expect(checkSummary(SUMMARY, "complaints", customer)).toContain('summary intent is not "complaints"');
    expect(checkSummary(SUMMARY.replace("+201001234567", "N/A"), "sales", {})).toEqual([]);
  });

  test("one question per message counts Arabic and Latin question marks", () => {
    const q: EvalCase = { ...c, turns: [{ user: "x", check: { oneQuestion: true } }], final: {} };
    expect(grade(q, [{ user: "x", reply: "أي كورس؟ وإيه المشكلة؟", handOvers: [] }]).map((f) => f.rule)).toContain(
      "one question per message",
    );
  });

  test("normalises alef forms, tashkeel and spaces", () => {
    expect(normalise("  إأآ  شُكْرًا ")).toBe("ااا شكرا");
  });
});

describe("local knowledge index", () => {
  const index = sections(
    "courses.md",
    [
      "# Courses",
      "## Etabs  \n**Type:** Recorded  \n**Original Title (AR):** تحليل وتصميم المنشآت باستخدام برنامج ETABS  \n**Lectures:** 6 Lecture",
      "## Civil - Bridges & Tunnels Course  \n**Original Title (AR):** دورة تصميم الكباري والأنفاق  \n**Duration:** 27 Hours",
    ].join("\n"),
  );

  test("finds a course by its Arabic title and by its English name", () => {
    expect(searchSections(index, "الكباري والانفاق", 1)[0]?.text).toContain("27 Hours");
    expect(searchSections(index, "ETABS lectures", 1)[0]?.text).toContain("6 Lecture");
    expect(searchSections(index, "", 3)).toEqual([]);
  });
});

describe("harness", () => {
  test("runs a case through the real runtime, records the hand-over and never calls out", async () => {
    const model = fakeModel();
    model.respond(
      new AIMessage({
        content: "",
        tool_calls: [
          {
            name: "hand_over",
            args: {
              department: "sales",
              summary: SUMMARY,
              fullName: "محمود عادل",
              course: "ETABS",
              complaintSummary: "",
            },
            id: "c1",
            type: "tool_call",
          },
        ],
      }),
    );
    model.respond(new AIMessage(CLOSING.sales));
    let t = 0;
    const spec = buildFahdSpec({ instructions: INSTRUCTIONS, kbId: newId("kb") });
    const c: EvalCase = {
      name: "harness",
      tags: [],
      customer,
      turns: [{ user: "عايز سعر كورس الإيتابس" }],
      final: { handOver: { department: "sales", course: /etabs/i, closing: "sales" }, handOverBy: 0 },
    };
    const result = await runCase(c, {
      spec,
      chatModel: async () => model as unknown as BaseChatModel,
      sections: [],
      clock: () => (t += 50),
    });
    expect(result.failures).toEqual([]);
    expect(result.turns[0]?.handOvers).toHaveLength(1);
    expect(result.turns[0]?.metrics.modelCalls).toBe(2);
    expect(result.turns[0]?.metrics.toolCalls).toEqual(["hand_over"]);
  });

  test("puts the customer's details in a data block, not in the instructions", () => {
    expect(customerBlock(customer)).toContain("phone: +201001234567");
    expect(customerBlock({})).toContain("name: unknown");
  });

  test("percentile uses the nearest rank", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 95)).toBe(0);
  });
});
