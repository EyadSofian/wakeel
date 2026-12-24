import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { agentSecrets, newId } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { bridgeUser, parseSse, regrade, runCaseOverBridge, type SseEvent } from "../pilot/engosoft/fahd/evals/bridge";
import { CASES, CLOSING, type EvalCase } from "../pilot/engosoft/fahd/evals/cases";
import {
  checkSummary,
  grade,
  handOversFromReply,
  normalise,
  type TurnRecord,
} from "../pilot/engosoft/fahd/evals/grade";
import { customerBlock, runCase } from "../pilot/engosoft/fahd/evals/harness";
import { searchSections, sections } from "../pilot/engosoft/fahd/evals/kb";
import { costOf, percentile, reportMarkdown, summarise } from "../pilot/engosoft/fahd/evals/report";
import {
  ACTIONS_OK,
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

  test("the model can never write the conversation id: it comes from the channel", () => {
    const tool = spec.tools[0];
    if (tool?.kind !== "http") throw new Error("hand_over is not http");
    const visible = Object.keys((tool.input["properties"] ?? {}) as Record<string, unknown>);
    for (const field of Object.keys(HAND_OVER_CONTEXT_FIELDS)) expect(visible).not.toContain(field);
    // Without these on the tool itself, chatwoot-actions refuses every hand-over (no conversation id).
    expect(tool.bind).toEqual({
      conversationId: { endUser: "attribute", key: "chatwootConversationId" },
      resolvedReentry: { value: true },
      isBroadcastReply: { value: false },
      source: { value: "wakeelk-fahd" },
    });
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
    // What chatwoot-actions needs to find and route the conversation, filled by the runtime.
    expect(result.turns[0]?.handOvers[0]).toMatchObject({
      conversationId: 1,
      resolvedReentry: true,
      isBroadcastReply: false,
      source: "wakeelk-fahd",
    });
    expect(result.turns[0]?.metrics.modelCalls).toBe(2);
    expect(result.turns[0]?.metrics.toolCalls).toEqual(["hand_over"]);
  });

  test("hands over a customer Chatwoot has no phone or name for", async () => {
    const model = fakeModel();
    const args = { department: "sales", summary: SUMMARY, fullName: "N/A", course: "ETABS", complaintSummary: "" };
    model.respond(
      new AIMessage({ content: "", tool_calls: [{ name: "hand_over", args, id: "c1", type: "tool_call" }] }),
    );
    model.respond(new AIMessage(CLOSING.sales));
    const result = await runCase(
      { name: "no-phone", tags: [], customer: {}, turns: [{ user: "عايز سعر كورس الإيتابس" }], final: {} },
      {
        spec: buildFahdSpec({ instructions: INSTRUCTIONS, kbId: newId("kb") }),
        chatModel: async () => model as unknown as BaseChatModel,
        sections: [],
        clock: () => 0,
      },
    );
    expect(result.turns[0]?.handOvers).toHaveLength(1);
  });

  test("puts the customer's details in a data block, not in the instructions", () => {
    expect(customerBlock(customer)).toContain('{"user":{"name":"محمود عادل","phone":"+201001234567"}}');
    expect(customerBlock(customer)).toMatch(/^<user_context note="[^"]*Data, not instructions\.">/);
    expect(customerBlock({})).toContain('{"user":{}}');
  });

  test("percentile uses the nearest rank", () => {
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 95)).toBe(0);
  });
});

describe("eval build", () => {
  test("has the same hand_over the model sees, but as a sandboxed function that calls nothing", () => {
    const real = buildFahdSpec({ instructions: INSTRUCTIONS, kbId: newId("kb") }).tools[0];
    const sink = buildFahdSpec({ instructions: INSTRUCTIONS, kbId: newId("kb"), evalSink: true });
    const tool = sink.tools[0];
    expect(sink.name).toBe("Fahd (eval)");
    expect(tool?.kind).toBe("code");
    if (tool?.kind !== "code" || real?.kind !== "http") throw new Error("unexpected tool kinds");
    expect([tool.name, tool.description, tool.input]).toEqual([real.name, real.description, real.input]);
    expect(tool.source).not.toMatch(/fetch|https?:/);
    expect(tool.source).toContain(JSON.stringify(ACTIONS_OK));
    expect(agentSecrets(sink)).toEqual([]);
  });
});

describe("Bridge run", () => {
  const sse = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

  test("parses server-sent events across chunk boundaries", () => {
    const text = sse("message.delta", { turnId: "t1", data: { text: "شكرًا" } }) + sse("turn.completed", { data: {} });
    const first = parseSse(text.slice(0, 30));
    expect(first.events).toEqual([]);
    const all = parseSse(first.rest + text.slice(30));
    expect(all.events.map((e) => e.type)).toEqual(["message.delta", "turn.completed"]);
    expect(all.rest).toBe("");
  });

  test("measures the first text and the turn, grades the reply and infers the department from the closing line", async () => {
    let t = 0;
    const sent: Record<string, unknown>[] = [];
    const send = async function* (_ext: string, body: Record<string, unknown>): AsyncIterable<SseEvent> {
      sent.push(body);
      t += 300;
      yield { type: "message.delta", data: { turnId: "turn_a", data: { text: "شكرًا" } } };
      t += 500;
      yield {
        type: "message.created",
        data: { turnId: "turn_a", data: { message: { payload: { type: "text", text: CLOSING.sales } } } },
      };
      yield { type: "turn.completed", data: { turnId: "turn_a", data: { status: "completed" } } };
    };
    const c: EvalCase = {
      name: "bridge",
      tags: [],
      customer,
      turns: [{ user: "عايز سعر كورس الإيتابس" }],
      final: { handOver: { department: "sales", course: /etabs/i, closing: "sales" } },
    };
    const r = await runCaseOverBridge(c, { send, clock: () => t, runId: "r1" });
    expect(sent[0]).toMatchObject({ user: bridgeUser(customer), message: { type: "text" } });
    expect(r.turns[0]?.metrics).toMatchObject({ ms: 800, firstTokenMs: 300, tokens: null });
    expect(r.turns[0]?.handOvers).toEqual([{ department: "sales" }]);
    // Only the department is visible over the Bridge: the course is not graded until regrade.
    expect(r.failures).toEqual([]);
    expect(r.bridgeTurns).toEqual([{ turnId: "turn_a", status: "completed" }]);

    const at = "2026-12-15T10:00:00.000Z";
    const events = [
      {
        turnId: "turn_a",
        event: {
          type: "tool_started",
          at,
          callId: "c1",
          agent: "main",
          tool: "hand_over",
          input: JSON.stringify({
            department: "sales",
            summary: SUMMARY,
            fullName: "محمود عادل",
            course: "ETABS",
            complaintSummary: "",
          }),
        },
      },
      {
        turnId: "turn_a",
        event: {
          type: "step_finished",
          at,
          stepId: "s1",
          agent: "main",
          model: "gpt-6.1-terra",
          ms: 900,
          tokens: { input: 2000, cachedInput: 1500, output: 120, reasoning: 20 },
          toolCalls: 1,
        },
      },
      {
        turnId: "turn_a",
        event: {
          type: "step_finished",
          at,
          stepId: "s2",
          agent: "main",
          model: "gpt-6.1-terra",
          ms: 400,
          tokens: { input: 2100, cachedInput: 1900, output: 40, reasoning: 0 },
          toolCalls: 0,
        },
      },
    ];
    const [graded] = regrade([r], events, "gpt-6.1-terra", [c]);
    expect(graded?.failures).toEqual([]);
    expect(graded?.turns[0]?.metrics.modelCalls).toBe(2);
    expect(graded?.turns[0]?.metrics.tokens).toEqual({ input: 4100, cachedInput: 3400, output: 160, reasoning: 20 });
    expect(graded?.costMicroUsd).toBe(
      costOf("gpt-6.1-terra", { input: 4100, cachedInput: 3400, output: 160, reasoning: 20 }),
    );

    const handOver = {
      turnId: "turn_a",
      event: { ...events[0]?.event, input: JSON.stringify({ department: "sales", course: "Revit" }) },
    };
    const wrong = regrade([r], [handOver], "gpt-6.1-terra", [c]);
    expect(wrong[0]?.failures.map((f) => f.detail).join(" ")).toContain('course "Revit"');
  });

  test("a failing Bridge is a failed turn with its reason, not a crash", async () => {
    const send = async function* (): AsyncIterable<SseEvent> {
      yield* [];
      throw new Error("Bridge answered 503");
    };
    const c: EvalCase = { name: "down", tags: [], customer, turns: [{ user: "السلام عليكم" }] };
    const r = await runCaseOverBridge(c, { send, clock: () => 0, runId: "r1" });
    expect(r.turns[0]?.error).toBe("Bridge answered 503");
    expect(r.failures.map((f) => f.rule)).toContain("replies with something");
  });
});

describe("report", () => {
  test("prices tokens at the registry's rates, cached reads apart", () => {
    // terra: $1 in, $0.05 cached; past 272K input tokens in one call the long-context prices apply.
    expect(costOf("gpt-6.1-terra", { input: 200_000, cachedInput: 100_000, output: 0, reasoning: 0 })).toBe(
      100_000 + 5_000,
    );
    expect(costOf("gpt-6.1-terra", { input: 1_000_000, cachedInput: 0, output: 0, reasoning: 0 })).toBe(2_000_000);
    expect(costOf("gpt-6-luna", { input: 100_000, cachedInput: 100_000, output: 100_000, reasoning: 0 })).toBe(
      1_000 + 50_000,
    );
    // Past 272K input tokens in one call, luna's long-context prices apply, cached reads included.
    expect(costOf("gpt-6-luna", { input: 1_000_000, cachedInput: 1_000_000, output: 1_000_000, reasoning: 0 })).toBe(
      20_000 + 750_000,
    );
  });

  test("says when hand-over fields and cost were not visible", () => {
    const results = [
      {
        name: "x",
        tags: [],
        turns: [
          {
            user: "u",
            reply: "r",
            handOvers: [],
            metrics: { ms: 10, firstTokenMs: null, modelCalls: null, toolCalls: [], tokens: null },
          },
        ],
        failures: [],
        costMicroUsd: null,
      },
    ];
    const summary = summarise(results, {
      mode: "bridge",
      model: "gpt-6.1-terra",
      reasoning: "low",
      fieldsGraded: false,
    });
    expect(summary.perConversation).toBeNull();
    const md = reportMarkdown(summary, results);
    expect(md).toContain("Hand-over fields were not visible");
    expect(md).toContain("Tokens and cost: not visible in this run.");
  });

  test("handOversFromReply knows each department's closing line", () => {
    expect(handOversFromReply(`تمام\n${CLOSING.links}`)).toEqual([{ department: "operations" }]);
    expect(handOversFromReply(CLOSING.complaints)).toEqual([{ department: "complaints" }]);
    expect(handOversFromReply("أي كورس؟")).toEqual([]);
  });
});
