import { AppError, AutonomousNode, type AutonomyMemory, type BotDefinition } from "@wakeel/contracts";
import { FakeLlm, makeBotDefinition } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { type AutonomyStepInput, createAutonomy, RUN_RESULT_MAX_CHARS, type RunOutcome } from "../../src/engine";
import type { TranscriptMessage } from "../../src/prompt/transcript";

/**
 * Task 6.5 (architecture §6.3): one iteration of the Autonomous Node, with the fake LLM and a
 * scripted sandbox. Acceptance: every branch of the loop; a rejected write is fed back and not applied.
 */

const NAME = "var_CustName00";
const ORDER = "var_OrderNo000";
const TIER = "var_TierLevel0";
const SECRET = "var_Internal00";
/** One writable variable of each remaining type, for the type checks. */
const TYPED = [
  ["var_TypeNumber", "number"],
  ["var_TypeBool00", "boolean"],
  ["var_TypeDate00", "date"],
  ["var_TypeObject", "object"],
  ["var_TypeArray0", "array"],
  ["var_TypeAny000", "any"],
] as const;
const base = makeBotDefinition({ name: "مساعد النور" });
const definition = {
  ...base,
  manifest: {
    ...base.manifest,
    variables: [
      { id: NAME, name: "name", scope: "user", type: "string", sensitive: false },
      { id: ORDER, name: "orderNumber", scope: "conversation", type: "string", sensitive: false },
      { id: TIER, name: "tier", scope: "conversation", type: "enum", enumValues: ["gold", "silver"], sensitive: false },
      { id: SECRET, name: "internalNote", scope: "conversation", type: "string", sensitive: false },
      ...TYPED.map(([id, type]) => ({ id, name: `t_${type}`, scope: "conversation", type, sensitive: false })),
    ],
  },
} as unknown as BotDefinition;

const node = AutonomousNode.parse({
  id: "node_Assistant0",
  type: "autonomous",
  name: "Assistant",
  instructions: "Help with orders.",
  variableAccess: [
    { variableId: NAME, mode: "read" },
    { variableId: ORDER, mode: "write" },
    { variableId: TIER, mode: "write" },
    ...TYPED.map(([variableId]) => ({ variableId, mode: "write" as const })),
  ],
  exits: [
    {
      id: "exit_Escalate00",
      name: "escalate",
      description: "Refund over the limit.",
      schema: { type: "object", properties: { amount: { type: "number" } }, required: ["amount"] },
    },
  ],
  allowHandoff: true,
  maxIterations: 3,
});

const M = ":::";

function setup(
  replies: string[],
  runs: RunOutcome[] = [],
  partial?: (p: { key: string; index: number; text: string; image?: { url: string; alt?: string } }) => void,
  activity?: (a: "thinking" | "looking_up") => void,
  nodeChanges: Partial<AutonomousNode> = {},
) {
  const llm = new FakeLlm();
  for (const r of replies) llm.scriptText(r);
  const codeCalls: { source: string; scopes: Record<string, unknown> }[] = [];
  const autonomy = createAutonomy({
    model: () => ({ stream: (r) => llm.stream({ model: "fake", ...r }) }),
    code: {
      run: async (req) => {
        codeCalls.push(req);
        const next = runs.shift();
        if (!next) throw new Error("no scripted run");
        return next;
      },
    },
    context: async () => ({
      definition,
      bot: { name: "مساعد النور" },
      env: {},
      transcript: [{ direction: "in", payload: { type: "text", text: "طلبي 5678 فين؟" } }],
      now: "2026-11-14T10:00:00.000Z",
    }),
    ...(partial ? { partial } : {}),
    ...(activity ? { activity } : {}),
  });
  const input = (memory?: AutonomyMemory, extra: Partial<AutonomyStepInput> = {}): AutonomyStepInput => ({
    node: { ...node, ...nodeChanges },
    location: { workflowId: definition.manifest.mainWorkflowId, nodeId: node.id },
    memory,
    scopes: { user: { name: "منى" }, conversation: {}, workflow: {}, turn: {} },
    turnId: "turn_01m7a256m0a13warwhczsjhx9b",
    stepSeq: 3,
    idempotencyKey: "turn_x:3",
    deadline: Date.parse("2026-11-14T10:02:00.000Z"),
    ...extra,
  });
  const lastPrompt = () => {
    const call = llm.calls.at(-1)?.request as { system: string; messages: { content: string }[] };
    return call.messages.map((m) => m.content).join("\n");
  };
  return { autonomy, input, codeCalls, lastPrompt, llm };
}

describe("one iteration", () => {
  test("say and listen: the messages go out and the node waits for the user", async () => {
    const s = setup([`${M}say text\nأهلاً يا منى، رقم الطلب كام؟\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(s.input());
    expect(r.messages).toEqual([{ type: "text", text: "أهلاً يا منى، رقم الطلب كام؟", format: "markdown" }]);
    expect(r.outcome).toEqual({
      type: "wait",
      wait: { kind: "listen", nodeId: node.id, since: "2026-11-14T10:00:00.000Z" },
    });
    expect(r.memory).toMatchObject({ iteration: 0, feedback: [] });
    expect(s.lastPrompt()).toContain('user.name (read only) = "منى"');
  });

  test("a run that returns a value iterates with the value as feedback; an exit in the same reply is ignored", async () => {
    const s = setup(
      [`${M}run\nreturn await tools.lookupOrder({ orderNumber: "5678" })\n${M}exit escalate {"amount": 10}\n${M}end`],
      [{ ok: true, returned: true, value: { status: "shipped" }, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({ type: "next" });
    expect(r.exit).toBeUndefined();
    expect(r.memory).toMatchObject({ iteration: 1, feedback: [{ kind: "run_result", text: '{"status":"shipped"}' }] });
    expect(s.codeCalls[0]?.source).toBe('return await tools.lookupOrder({ orderNumber: "5678" })');
  });

  /** A passage as big as the chunker makes one: 500 estimated tokens of Arabic. */
  const passage = (n: number) => ({
    token: `[[c${n}]]`,
    title: "engosoft_courses.md",
    section: "الدورات › التكييف والتبريد",
    text: `${n} ${"دورة التكييف والتبريد المركزي للمهندسين، حساب الأحمال وتصميم مجاري الهواء. ".repeat(17)}`.slice(
      0,
      1250,
    ),
  });

  test("five full-size Arabic passages from a knowledge search reach the model whole", async () => {
    const value = [1, 2, 3, 4, 5].map(passage);
    const s = setup(
      [`${M}run\nreturn await tools.searchKnowledge("HVAC")\n${M}end`],
      [{ ok: true, returned: true, value, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    const text = r.memory.feedback.find((f) => f.kind === "run_result")?.text ?? "";
    expect(text).toBe(JSON.stringify(value));
    expect(text).not.toContain("(cut)");
  });

  test("a list over the size limit keeps whole items and says how many were left out", async () => {
    const value = Array.from({ length: 20 }, (_, i) => passage(i + 1));
    const s = setup(
      [`${M}run\nreturn await tools.searchKnowledge("HVAC")\n${M}end`],
      [{ ok: true, returned: true, value, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    const text = r.memory.feedback.find((f) => f.kind === "run_result")?.text ?? "";
    const [json = "", note] = text.split("\n");
    const kept = JSON.parse(json) as unknown[];
    expect(kept.length).toBeGreaterThan(5);
    expect(kept).toEqual(value.slice(0, kept.length));
    expect(note).toBe(
      `${20 - kept.length} of 20 items were left out: the result is over the size limit. Return fewer or shorter items to see them.`,
    );
    expect(text.length).toBeLessThanOrEqual(RUN_RESULT_MAX_CHARS + 200);
  });

  /**
   * The Engosoft pilot (2026-11-30): a dashboard read returned `{ summary, rows: [67 people] }`. It was
   * cut mid-row with "… (cut)", and the agent ranked the few rows it saw as if they were everyone.
   */
  test("an object holding a long list keeps whole rows and says how many of that list it saw", async () => {
    const row = (i: number) => ({
      kind: "salesperson",
      label: `مندوب ${i}`,
      line: `مندوب ${i} — ${"تفاصيل الأداء ".repeat(25)}`,
      metrics: { paidRevenue: 1000 + i, cleanLeads: i },
    });
    const value = {
      status: "OK",
      summary: { revenue: 123_456.78 },
      rows: Array.from({ length: 67 }, (_, i) => row(i)),
    };
    const s = setup(
      [`${M}run\nreturn await tools.insightsRead({ surface: "teams" })\n${M}end`],
      [{ ok: true, returned: true, value, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    const text = r.memory.feedback.find((f) => f.kind === "run_result")?.text ?? "";
    const [json = "", note = ""] = text.split("\n");
    const seen = JSON.parse(json) as typeof value;
    expect(seen.status).toBe("OK");
    expect(seen.summary).toEqual(value.summary);
    expect(seen.rows.length).toBeGreaterThan(5);
    expect(seen.rows).toEqual(value.rows.slice(0, seen.rows.length));
    expect(note).toContain(`rows: ${seen.rows.length} of 67 items shown`);
    expect(note).toContain("not everything");
    expect(text).not.toContain("(cut)");
    expect(text.length).toBeLessThanOrEqual(RUN_RESULT_MAX_CHARS + 400);
  });

  test("several lists in one object are shortened largest first, and each is reported", async () => {
    const value = {
      big: Array.from({ length: 40 }, (_, i) => ({ i, text: "ب".repeat(400) })),
      small: Array.from({ length: 3 }, (_, i) => ({ i })),
      nested: { items: Array.from({ length: 30 }, (_, i) => ({ i, text: "ج".repeat(200) })) },
    };
    const s = setup(
      [`${M}run\nreturn await tools.insightsGet({ endpoint: "/api/x" })\n${M}end`],
      [{ ok: true, returned: true, value, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    const text = r.memory.feedback.find((f) => f.kind === "run_result")?.text ?? "";
    const [json = "", note = ""] = text.split("\n");
    const seen = JSON.parse(json) as typeof value;
    expect(seen.small).toEqual(value.small);
    expect(note).toContain(`big: ${seen.big.length} of 40 items shown`);
    if (seen.nested.items.length < 30)
      expect(note).toContain(`nested.items: ${seen.nested.items.length} of 30 items shown`);
    expect(note).not.toContain("small:");
    expect(text.length).toBeLessThanOrEqual(RUN_RESULT_MAX_CHARS + 400);
  });

  test("a value over the size limit that is not a list is cut at the limit", async () => {
    const s = setup(
      [`${M}run\nreturn await tools.lookupOrder({ orderNumber: "5678" })\n${M}end`],
      [{ ok: true, returned: true, value: { note: "ا".repeat(RUN_RESULT_MAX_CHARS + 10) }, patches: {} }],
    );
    const r = await s.autonomy.step(s.input());
    const text = r.memory.feedback.find((f) => f.kind === "run_result")?.text ?? "";
    expect(text).toHaveLength(RUN_RESULT_MAX_CHARS + "… (cut)".length);
    expect(text.endsWith("… (cut)")).toBe(true);
  });

  test("a run without return followed by an exit leaves through it, with its data and the accepted writes", async () => {
    const s = setup(
      [`${M}run\nconversation.orderNumber = "5678"\n${M}exit escalate {"amount": 2500}\n${M}end`],
      [{ ok: true, returned: false, patches: { conversation: { set: { orderNumber: "5678" } } } }],
    );
    const r = await s.autonomy.step(s.input({ iteration: 2, memo: {}, feedback: [] }));
    expect(r.outcome).toEqual({ type: "goto", port: "exit:exit_Escalate00" });
    expect(r.exit).toEqual({ name: "escalate", data: { amount: 2500 } });
    expect(r.writes).toEqual([{ scope: "conversation", variableId: ORDER, value: "5678" }]);
    expect(r.memory.iteration).toBe(0);
  });

  test("a rejected write is explained to the model and not applied; the accepted one is", async () => {
    const s = setup(
      [
        `${M}run\nuser.name = "x"; conversation.tier = "platinum"; conversation.internalNote = "y"; conversation.orderNumber = 5678; conversation.orderNumber = "5678"\n${M}end`,
      ],
      [
        {
          ok: true,
          returned: false,
          patches: {
            user: { set: { name: "حد تاني" } },
            conversation: { set: { tier: "platinum", internalNote: "y", orderNumber: "5678" } },
          },
        },
      ],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.writes).toEqual([{ scope: "conversation", variableId: ORDER, value: "5678" }]);
    expect(r.outcome).toEqual({ type: "next" });
    const fb = r.memory.feedback.find((f) => f.kind === "write_rejected")?.text ?? "";
    expect(fb).toContain("user.name was not changed: it is read only here.");
    expect(fb).toContain(
      'conversation.tier was not changed: it must be one of "gold", "silver", not string "platinum".',
    );
    expect(fb).toContain("conversation.internalNote was not changed: this node has no access to it.");
  });

  test("a wrongly typed write is rejected even when access allows it", async () => {
    const s = setup(
      [`${M}run\nconversation.orderNumber = 5678\n${M}end`],
      [{ ok: true, returned: false, patches: { conversation: { set: { orderNumber: 5678 } } } }],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.writes).toBeUndefined();
    expect(r.memory.feedback[0]?.text).toBe(
      "conversation.orderNumber was not changed: it must be a string, not number 5678.",
    );
  });

  test("code that throws is fed back with its line, and nothing it changed is kept", async () => {
    const s = setup(
      [`${M}run\nthrow new Error("boom")\n${M}end`],
      [{ ok: false, error: { message: "boom", line: 1 } }],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({ type: "next" });
    expect(r.writes).toBeUndefined();
    expect(r.memory.feedback).toEqual([
      { kind: "run_error", text: "Your code failed on line 1: boom. Nothing it changed was kept." },
    ]);
  });

  test("an invalid exit is fed back as exit_invalid; messages already sent are mentioned", async () => {
    const s = setup([`${M}say text\nلحظة\n${M}exit escalate {"amount": "كتير"}\n${M}end`]);
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({ type: "next" });
    expect(r.messages).toHaveLength(1);
    expect(r.memory.feedback[0]?.kind).toBe("exit_invalid");
    expect(r.memory.feedback[0]?.text).toContain("1 message from that reply was already sent");
  });

  test("the handoff exit hands the conversation over with its reason", async () => {
    const s = setup([`${M}say text\nهحولك لزميل\n${M}exit handoff {"reason": "refund dispute"}\n${M}end`]);
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({ type: "handoff", reason: "refund dispute", summary: "", variables: {} });
  });

  test("a reply with no directives is recovered as a message and listen, and flagged", async () => {
    const s = setup(["طلبك اتشحن امبارح."]);
    const r = await s.autonomy.step(s.input());
    expect(r.messages?.[0]).toMatchObject({ type: "text", text: "طلبك اتشحن امبارح." });
    expect(r.outcome).toMatchObject({ type: "wait" });
    expect(r.logs).toEqual([
      { level: "warn", message: "protocol_recovered: the reply's text had no :::say line and was sent as text" },
    ]);
  });
});

describe("partial text while the model writes (ADR-062)", () => {
  test("a text say streams as it grows, keyed by turn, iteration and index, without directives or citation tokens", async () => {
    const seen: { key: string; index: number; text: string }[] = [];
    const s = setup(
      [
        `${M}say text\nكورس Primavera P6 [[c1]] فيه 3 مستويات\n${M}say text\nتحب أبعتلك السعر؟\n${M}exit listen\n${M}end`,
      ],
      [],
      (p) => seen.push(p),
    );
    const r = await s.autonomy.step(s.input());
    expect(r.messages).toHaveLength(2);
    expect(seen.length).toBeGreaterThan(2);
    const first = seen.filter((p) => p.index === 0);
    const second = seen.filter((p) => p.index === 1);
    expect(first.every((p) => p.key === "turn_01m7a256m0a13warwhczsjhx9b:1:0")).toBe(true);
    expect(second.every((p) => p.key === "turn_01m7a256m0a13warwhczsjhx9b:1:1")).toBe(true);
    expect(first.at(-1)?.text).toBe("كورس Primavera P6 فيه 3 مستويات");
    expect(second.at(-1)?.text).toBe("تحب أبعتلك السعر؟");
    for (const p of seen) {
      expect(p.text).not.toContain(":::");
      expect(p.text).not.toContain("[[");
      expect(p.text).not.toBe("");
    }
    // The same text is not sent twice in a row.
    for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toEqual(seen[i - 1]);
  });

  test("a picture goes out as soon as its line is complete, before the text after it is written (ADR-070)", async () => {
    const seen: { key: string; index: number; text: string; image?: { url: string; alt?: string } }[] = [];
    const url = "https://engosoft.com/web/image/product.template/1109/image_512";
    const s = setup(
      [
        `${M}say image {"url":"${url}","alt":"دورة CFM"}\n${M}say text\nدورة **CFM** [[c1]] بتجهزك للاختبار\n${M}exit listen\n${M}end`,
      ],
      [],
      (p) => seen.push(p),
      undefined,
      { messageTypes: ["text", "image"] },
    );
    const r = await s.autonomy.step(s.input());
    expect(r.messages?.map((m) => m.type)).toEqual(["image", "text"]);
    const pictures = seen.filter((p) => p.image);
    expect(pictures).toEqual([
      { key: "turn_01m7a256m0a13warwhczsjhx9b:1:0", index: 0, text: "", image: { url, alt: "دورة CFM" } },
    ]);
    // It is the first thing sent; every text partial after it is message 1.
    expect(seen[0]).toEqual(pictures[0]);
    expect(seen.slice(1).every((p) => p.index === 1 && !p.image)).toBe(true);
  });

  test("a picture after the text goes out once, with its caption and without citation tokens", async () => {
    const seen: { index: number; text: string; image?: { url: string } }[] = [];
    const url = "https://engosoft.com/web/image/product.template/1109/image_512";
    const s = setup(
      [`${M}say text\nدورة CFM\n${M}say image {"url":"${url}"}\nالمحاضر د. عمرو [[c2]]\n${M}exit listen\n${M}end`],
      [],
      (p) => seen.push(p),
      undefined,
      { messageTypes: ["text", "image"] },
    );
    await s.autonomy.step(s.input());
    expect(seen.filter((p) => p.image)).toEqual([
      { key: "turn_01m7a256m0a13warwhczsjhx9b:1:1", index: 1, text: "المحاضر د. عمرو", image: { url } },
    ]);
  });

  test("a picture the node may not send is never streamed", async () => {
    const seen: { image?: unknown }[] = [];
    const s = setup(
      [
        `${M}say image {"url":"https://engosoft.com/a.webp"}\n${M}exit listen\n${M}end`,
        `${M}say text\nتمام\n${M}exit listen\n${M}end`,
      ],
      [],
      (p) => seen.push(p),
    );
    await s.autonomy.step(s.input());
    expect(seen.some((p) => p.image)).toBe(false);
  });

  test("code and exits never stream", async () => {
    const seen: unknown[] = [];
    const s = setup(
      [`${M}run\nreturn await tools.lookupOrder({ orderNumber: "5678" })\n${M}end`],
      [{ ok: true, returned: true, value: { status: "shipped" }, patches: {} }],
      (p) => seen.push(p),
    );
    await s.autonomy.step(s.input());
    expect(seen).toEqual([]);
  });
});

describe("what the bot is doing, for the waiting words (ADR-067)", () => {
  test("thinking before the model writes, looking up while its code calls tools", async () => {
    const seen: string[] = [];
    const s = setup(
      [`${M}run\nreturn await tools.lookupOrder({ orderNumber: "5678" })\n${M}end`],
      [{ ok: true, returned: true, value: { status: "shipped" }, patches: {} }],
      undefined,
      (a) => seen.push(a),
    );
    await s.autonomy.step(s.input());
    expect(seen).toEqual(["thinking", "looking_up"]);
  });

  test("code that calls no tool is not called looking up", async () => {
    const seen: string[] = [];
    const s = setup(
      [`${M}run\nconversation.market = "EG";\n${M}end`],
      [{ ok: true, returned: false, patches: { conversation: { set: { market: "EG" } } } }],
      undefined,
      (a) => seen.push(a),
    );
    await s.autonomy.step(s.input());
    expect(seen).toEqual(["thinking"]);
  });

  test("a reply with no code is only thinking", async () => {
    const seen: string[] = [];
    const s = setup([`${M}say text\nأهلاً\n${M}exit listen\n${M}end`], [], undefined, (a) => seen.push(a));
    await s.autonomy.step(s.input());
    expect(seen).toEqual(["thinking"]);
  });
});

describe("across iterations", () => {
  test("feedback from the previous iteration is shown once, then cleared", async () => {
    const s = setup([`${M}say text\nتمام\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(
      s.input({ iteration: 1, memo: {}, feedback: [{ kind: "run_result", text: '{"status":"shipped"}' }] }),
    );
    expect(s.lastPrompt()).toContain('<data source="feedback:run_result">\n{"status":"shipped"}');
    expect(r.memory.feedback).toEqual([]);
  });

  test("a rejected reply keeps the tool result it was answering, so the tool is not called again (ADR-063)", async () => {
    // The Engosoft pilot: the model answered from a tool result, the reply was rejected, and with the
    // result gone from its feedback it called the same tool again, six times, until the limit.
    const s = setup([`Let me check.\n${M}run\nreturn 1\n${M}end`]);
    const r = await s.autonomy.step(
      s.input({ iteration: 1, memo: {}, feedback: [{ kind: "run_result", text: '{"posts":[{"title":"CFM"}]}' }] }),
    );
    expect(r.memory.feedback.map((f) => f.kind)).toEqual(["run_result", "protocol_error"]);
    expect(r.memory.feedback[0]?.text).toBe('{"posts":[{"title":"CFM"}]}');
  });

  test("a rejected reply does not carry earlier errors forward", async () => {
    const s = setup([`Let me check.\n${M}run\nreturn 1\n${M}end`]);
    const r = await s.autonomy.step(
      s.input({ iteration: 1, memo: {}, feedback: [{ kind: "run_error", text: "TypeError" }] }),
    );
    expect(r.memory.feedback.map((f) => f.kind)).toEqual(["protocol_error"]);
  });

  test("results of earlier iterations in the same turn stay visible, within a budget (ADR-063)", async () => {
    // The pilot: searching Revit, then AutoCAD, then Revit again, because each search hid the last one.
    const s = setup(
      [`${M}run\nreturn await tools.searchKnowledge("AutoCAD")\n${M}end`],
      [{ ok: true, returned: true, value: { course: "AutoCAD" }, patches: {} }],
    );
    const r = await s.autonomy.step(
      s.input({ iteration: 1, memo: {}, feedback: [{ kind: "run_result", text: '{"course":"Revit"}' }] }),
    );
    expect(r.memory.feedback.map((f) => f.text)).toEqual(['{"course":"Revit"}', '{"course":"AutoCAD"}']);
  });

  test("the oldest results go first when the turn's results pass the budget", async () => {
    const big = (n: number) => ({ kind: "run_result" as const, text: `${n}`.padEnd(12_000, "x") });
    const s = setup([`${M}run\nreturn 1\n${M}end`], [{ ok: true, returned: true, value: "new", patches: {} }]);
    const r = await s.autonomy.step(s.input({ iteration: 1, memo: {}, feedback: [big(1), big(2), big(3)] }));
    expect(r.memory.feedback.map((f) => f.text.slice(0, 1))).toEqual(["2", "3", '"']);
    expect(r.memory.feedback.reduce((n, f) => n + f.text.length, 0)).toBeLessThanOrEqual(36_000);
  });

  test("a new message from the user starts without the previous turn's results", async () => {
    const s = setup([`${M}run\nreturn 1\n${M}end`], [{ ok: true, returned: true, value: 2, patches: {} }]);
    const r = await s.autonomy.step(
      s.input(
        { iteration: 2, memo: {}, feedback: [{ kind: "run_result", text: "old turn" }] },
        { resume: { kind: "message", event: { text: "سؤال جديد" } } },
      ),
    );
    expect(r.memory.feedback.map((f) => f.text)).toEqual(["2"]);
  });

  test("the iteration limit fails the node with autonomy_loop_exceeded", async () => {
    const s = setup([]);
    await expect(s.autonomy.step(s.input({ iteration: 3, memo: {}, feedback: [] }))).rejects.toMatchObject({
      code: "autonomy_loop_exceeded",
    });
    expect(AppError).toBeDefined();
  });

  test("a user's reply after listen starts a fresh budget", async () => {
    const s = setup([`${M}say text\nتمام\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(
      s.input({ iteration: 3, memo: {}, feedback: [] }, { resume: { kind: "message", event: { text: "5678" } } }),
    );
    expect(r.outcome).toMatchObject({ type: "wait" });
  });

  test("memo and turn are the node's scratch space; an oversized memo is refused", async () => {
    const s = setup(
      [`${M}run\nmemo.step = 2; turn.lookups = 1\n${M}end`, `${M}run\nmemo.blob = big\n${M}end`],
      [
        { ok: true, returned: false, patches: { memo: { set: { step: 2 } }, turn: { set: { lookups: 1 } } } },
        { ok: true, returned: false, patches: { memo: { set: { blob: "x".repeat(20_000) } } } },
      ],
    );
    const first = await s.autonomy.step(s.input());
    expect(first.memory.memo).toEqual({ step: 2 });
    expect(first.turn).toEqual({ lookups: 1 });
    expect(s.codeCalls[0]?.scopes["memo"]).toEqual({});
    const second = await s.autonomy.step(s.input(first.memory));
    expect(second.memory.memo).toEqual({ step: 2 });
    expect(second.memory.feedback[0]?.text).toBe("memo was not changed: it would be over 16 KB.");
  });
});

describe("suspending tools (architecture §6.3, ADR-035)", () => {
  const pending = {
    toolId: "tool_AskAddr000",
    name: "askAddress",
    workflowId: "wf_AskAddres0",
    input: { reason: "delivery" },
    toolCallId: "turn_x:3:run:askAddress",
  };
  const pendingTool = {
    toolId: pending.toolId,
    toolCallId: pending.toolCallId,
    name: pending.name,
    input: pending.input,
  };
  const after = "Code after that call did not run, and the variables it set were not kept.";

  test("a workflow tool ends the run at the call: the node calls the workflow and keeps the call pending", async () => {
    const s = setup(
      [
        `${M}say text\nهسألك عن العنوان\n${M}run\nconversation.orderNumber = "5678"\nawait tools.askAddress({ reason: "delivery" })\n${M}end`,
      ],
      [{ ok: false, suspended: pending }],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({
      type: "call",
      workflowId: "wf_AskAddres0",
      inputs: { reason: "delivery" },
      outputs: {},
      toolCallId: "turn_x:3:run:askAddress",
    });
    expect(r.messages).toEqual([{ type: "text", text: "هسألك عن العنوان", format: "markdown" }]);
    expect(r.writes).toBeUndefined();
    expect(r.memory.pendingTool).toEqual(pendingTool);
    // The budget continues: an inline workflow called in every iteration still hits maxIterations.
    expect(r.memory.iteration).toBe(1);
  });

  test("when the workflow returns, the next iteration reads its outputs and that the rest did not run", async () => {
    const s = setup([`${M}say text\nهنوصله على ١٢ شارع التحرير\n${M}exit listen\n${M}end`]);
    // What the engine writes when the called frame returns (turn.ts #return).
    const raw = JSON.stringify({ toolCallId: pending.toolCallId, outputs: { address: "١٢ شارع التحرير" } });
    const r = await s.autonomy.step(
      s.input({ iteration: 1, memo: {}, feedback: [{ kind: "tool_resumed", text: raw }], pendingTool }),
    );
    expect(s.lastPrompt()).toContain(`Tool askAddress finished with {"address":"١٢ شارع التحرير"}. ${after}`);
    expect(r.memory.pendingTool).toBeUndefined();
    expect(r.memory.feedback).toEqual([]);
  });

  test("a submitted tool result resumes the node with a fresh budget", async () => {
    const s = setup([`${M}say text\nتم الدفع\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(
      s.input(
        { iteration: 3, memo: {}, feedback: [], pendingTool },
        {
          resume: {
            kind: "tool_result",
            toolCallId: pending.toolCallId,
            event: { kind: "tool_result", payload: { toolCallId: pending.toolCallId, result: { paid: true } } },
          },
        },
      ),
    );
    expect(s.lastPrompt()).toContain(`Tool askAddress finished with {"paid":true}. ${after}`);
    expect(r.outcome).toMatchObject({ type: "wait" });
    expect(r.memory.pendingTool).toBeUndefined();
  });

  test("a submitted error is fed back as a failure", async () => {
    const s = setup([`${M}say text\nالدفع ما تمش\n${M}exit listen\n${M}end`]);
    await s.autonomy.step(
      s.input(
        { iteration: 1, memo: {}, feedback: [], pendingTool },
        {
          resume: {
            kind: "tool_result",
            toolCallId: pending.toolCallId,
            event: {
              kind: "tool_result",
              payload: { toolCallId: pending.toolCallId, error: { message: "card declined" } },
            },
          },
        },
      ),
    );
    expect(s.lastPrompt()).toContain(`Tool askAddress failed: card declined. ${after}`);
  });

  test("a result for a call that is not pending is ignored", async () => {
    const s = setup([`${M}say text\nلسه مستني\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(
      s.input(
        { iteration: 1, memo: {}, feedback: [], pendingTool },
        {
          resume: { kind: "tool_result", toolCallId: "other", event: { kind: "tool_result", payload: { result: 1 } } },
        },
      ),
    );
    expect(s.lastPrompt()).not.toContain("finished with");
    expect(r.memory.pendingTool).toEqual(pendingTool);
  });

  test("a tool that waits for an outside result makes the node wait for it", async () => {
    const external = {
      toolId: "tool_Pay0000000",
      name: "charge",
      input: { amount: 10 },
      toolCallId: "turn_x:3:run:charge",
      reason: "waiting for the payment page",
    };
    const s = setup([`${M}run\nawait tools.charge({ amount: 10 })\n${M}end`], [{ ok: false, suspended: external }]);
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toEqual({
      type: "wait",
      wait: {
        kind: "tool",
        nodeId: node.id,
        toolId: "tool_Pay0000000",
        toolCallId: "turn_x:3:run:charge",
        reason: "waiting for the payment page",
        since: "2026-11-14T10:00:00.000Z",
      },
    });
    expect(r.memory.pendingTool?.toolCallId).toBe("turn_x:3:run:charge");
  });
});

describe("citations (architecture §6.5)", () => {
  test("citation tokens never reach the user", async () => {
    const s = setup([`${M}say text\nالشحن بياخد ٣ أيام [[c1]].\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(s.input());
    expect(r.messages).toEqual([{ type: "text", text: "الشحن بياخد ٣ أيام.", format: "markdown" }]);
  });
});

describe("write types", () => {
  test.each([
    ["number", 3, "x"],
    ["boolean", true, "yes"],
    ["date", "2026-11-14", "next week"],
    ["object", { a: 1 }, [1]],
    ["array", [1, 2], { a: 1 }],
    ["any", null, undefined],
  ] as const)("a %s accepts %j and refuses %j", async (type, good, bad) => {
    const name = `t_${type}`;
    const set: Record<string, unknown> = { [name]: good };
    const s = setup(
      [`${M}run\nx\n${M}end`, `${M}run\nx\n${M}end`],
      [
        { ok: true, returned: false, patches: { conversation: { set } } } as RunOutcome,
        { ok: true, returned: false, patches: { conversation: { set: { [name]: bad ?? null } } } } as RunOutcome,
      ],
    );
    const first = await s.autonomy.step(s.input());
    expect(first.writes).toHaveLength(1);
    const second = await s.autonomy.step(s.input());
    if (type === "any") expect(second.writes).toHaveLength(1);
    else expect(second.memory.feedback[0]?.text).toContain(`it must be a ${type}`);
  });
});

describe("resume edge cases", () => {
  const pendingTool = { toolId: "tool_AskAddr000", toolCallId: "k:askAddress", name: "askAddress", input: {} };
  const reply = `${M}say text\nتمام\n${M}exit listen\n${M}end`;

  test("feedback that is not the engine's record, or is for another call, is left as it is", async () => {
    const s = setup([reply]);
    const r = await s.autonomy.step(
      s.input({
        iteration: 1,
        memo: {},
        feedback: [
          { kind: "run_result", text: "1" },
          { kind: "tool_resumed", text: "not json" },
          { kind: "tool_resumed", text: JSON.stringify({ toolCallId: "other", outputs: {} }) },
        ],
        pendingTool,
      }),
    );
    expect(s.lastPrompt()).toContain("not json");
    expect(r.memory.pendingTool).toEqual(pendingTool);
  });

  test("a workflow that returned no outputs, and a submitted error without a message", async () => {
    const s = setup([reply, reply]);
    await s.autonomy.step(
      s.input({
        iteration: 1,
        memo: {},
        feedback: [{ kind: "tool_resumed", text: JSON.stringify({ toolCallId: "k:askAddress" }) }],
        pendingTool,
      }),
    );
    expect(s.lastPrompt()).toContain("Tool askAddress finished with {}.");
    await s.autonomy.step(
      s.input(
        { iteration: 1, memo: {}, feedback: [], pendingTool },
        { resume: { kind: "tool_result", toolCallId: "k:askAddress", event: { payload: { error: {} } } } },
      ),
    );
    expect(s.lastPrompt()).toContain("Tool askAddress failed: the tool reported an error.");
  });

  test("a submitted result with no value reads as null; with nothing pending, nothing happens", async () => {
    const s = setup([reply, reply]);
    await s.autonomy.step(
      s.input(
        { iteration: 1, memo: {}, feedback: [], pendingTool },
        { resume: { kind: "tool_result", toolCallId: "k:askAddress", event: "odd" } },
      ),
    );
    expect(s.lastPrompt()).toContain("Tool askAddress finished with null.");
    const r = await s.autonomy.step(
      s.input(undefined, { resume: { kind: "tool_result", toolCallId: "k:askAddress", event: {} } }),
    );
    expect(r.memory.feedback).toEqual([]);
  });

  test("a suspension without logs or messages, and a workflow call with no input", async () => {
    const s = setup(
      [`${M}run\nawait tools.askAddress()\n${M}end`],
      [
        {
          ok: false,
          suspended: {
            toolId: "tool_AskAddr000",
            name: "askAddress",
            workflowId: "wf_AskAddres0",
            input: null,
            toolCallId: "k:askAddress",
          },
          logs: [{ level: "info", message: "before" }],
        },
      ],
    );
    const r = await s.autonomy.step(s.input());
    expect(r.outcome).toMatchObject({ type: "call", inputs: {} });
    expect(r.messages).toBeUndefined();
    expect(r.logs?.map((l) => l.message)).toEqual(["before", "askAddress ended the run block; waiting for its result"]);
  });

  test("a text that is only a citation token is not sent", async () => {
    const s = setup([`${M}say text\n[[c1]]\n${M}exit listen\n${M}end`]);
    const r = await s.autonomy.step(s.input());
    expect(r.messages).toBeUndefined();
  });
});

describe("the iteration's trace (task 6.9)", () => {
  test("a run that returns: the reply, the code, the value, the model call and the tool calls", async () => {
    const tool = {
      name: "lookupOrder",
      toolType: "code" as const,
      sideEffects: false,
      input: { orderNumber: "5678" },
      output: { status: "shipped" },
      startedAt: "2026-11-14T10:00:00.000Z",
      durationMs: 40,
    };
    const reply = `${M}run\nreturn await tools.lookupOrder({ orderNumber: "5678" })\n${M}end`;
    const s = setup([reply], [{ ok: true, returned: true, value: { status: "shipped" }, patches: {}, tools: [tool] }]);
    const r = await s.autonomy.step(s.input());
    expect(r.iteration).toMatchObject({
      index: 1,
      status: "run_result",
      code: 'return await tools.lookupOrder({ orderNumber: "5678" })',
      result: { status: "shipped" },
      tools: [tool],
      llm: { finishReason: "stop", usage: { inputTokens: expect.any(Number) } },
    });
    expect(r.iteration?.response).toContain(":::run");
    const prompt = r.iteration?.llm.prompt as { system: string; messages: unknown[] };
    expect(prompt.system).toContain("You are the reasoning step");
    expect(prompt.messages.length).toBeGreaterThan(0);
  });

  test.each([
    ["an exit", `${M}say text\nتمام\n${M}exit listen\n${M}end`, [], { status: "exit", exit: "listen" }],
    ["a protocol error", `${M}run\nx\n${M}run\ny\n${M}end`, [], { status: "protocol_error" }],
    ["an invalid exit", `${M}exit escalate {"amount": "x"}\n${M}end`, [], { status: "exit_invalid" }],
    ["a recovered reply", "طلبك اتشحن.", [], { status: "recovered", exit: "listen" }],
    [
      "code that throws",
      `${M}run\nthrow 1\n${M}end`,
      [{ ok: false, error: { message: "boom", line: 1 } }],
      { status: "run_error", result: { message: "boom", line: 1 } },
    ],
    [
      "a suspending tool",
      `${M}run\nawait tools.askAddress()\n${M}end`,
      [
        {
          ok: false,
          suspended: {
            toolId: "tool_AskAddr000",
            name: "askAddress",
            workflowId: "wf_AskAddres0",
            input: {},
            toolCallId: "k",
          },
        },
      ],
      { status: "suspended", result: { tool: "askAddress", toolCallId: "k" } },
    ],
  ] as const)("%s is recorded with its status", async (_name, reply, runs, expected) => {
    const s = setup([reply], [...(runs as unknown as RunOutcome[])]);
    const r = await s.autonomy.step(s.input());
    expect(r.iteration).toMatchObject(expected);
  });
});

/** ADR-058 §2: the node's reasoning effort reaches the model call, and the trace records what was sent. */
describe("reasoning effort", () => {
  const reply = `${M}say text\nتمام\n${M}exit listen\n${M}end`;
  function withModel(result: Record<string, unknown>, transcript: TranscriptMessage[] = []) {
    const requests: Record<string, unknown>[] = [];
    const autonomy = createAutonomy({
      model: () => ({
        stream: (r) => {
          requests.push(r);
          return {
            textStream: (async function* () {
              yield reply;
            })(),
            result: Promise.resolve({ text: reply, finishReason: "stop", ...result }),
          };
        },
      }),
      code: { run: async () => ({ ok: true, returned: false, patches: {} }) },
      context: async () => ({ definition, bot: {}, env: {}, transcript, now: "2026-11-14T10:00:00.000Z" }),
    });
    return { autonomy, requests };
  }
  const input = (n: AutonomousNode): AutonomyStepInput => ({
    node: n,
    location: { workflowId: definition.manifest.mainWorkflowId, nodeId: n.id },
    memory: undefined,
    scopes: { user: {}, conversation: {}, workflow: {}, turn: {} },
    turnId: "turn_01m7a256m0a13warwhczsjhx9b",
    stepSeq: 1,
    idempotencyKey: "turn_x:1",
    deadline: Date.parse("2026-11-14T10:02:00.000Z"),
  });

  test("a node's effort is asked for, and the requested and sent values are traced", async () => {
    const m = withModel({
      model: "gpt-6.1-sol",
      reasoning: { requested: "none", sent: "low" },
      usage: { inputTokens: 10, outputTokens: 30, reasoningTokens: 24 },
    });
    const r = await m.autonomy.step(input({ ...node, reasoning: "none" }));
    expect(m.requests[0]).toMatchObject({ reasoning: "none" });
    expect(r.iteration?.llm).toMatchObject({ reasoning: { requested: "none", sent: "low" }, reasoningTokens: 24 });
  });

  const said = (text: string): TranscriptMessage => ({ direction: "in", payload: { type: "text", text } });
  const asked = (text: string): TranscriptMessage => ({ direction: "out", payload: { type: "text", text } });

  test("auto answers a greeting without reasoning (ADR-065)", async () => {
    const m = withModel({ model: "gpt-6.1-terra" }, [said("السلام عليكم")]);
    await m.autonomy.step(input({ ...node, reasoning: "auto" }));
    expect(m.requests[0]).toMatchObject({ reasoning: "none" });
  });

  const mechanical = [
    said("السلام عليكم"),
    asked("ما اسمك الكريم؟"),
    said("اياد"),
    asked("في أي مجال تعمل؟"),
    said("ميكانيكا"),
  ];

  test("auto fetches without thinking once the customer has said enough, on the node's model (ADR-072)", async () => {
    const m = withModel({ model: "gpt-6.1-terra" }, mechanical);
    await m.autonomy.step(input({ ...node, reasoning: "auto", fastModel: "openai:gpt-6-luna" }));
    expect(m.requests[0]).toMatchObject({ reasoning: "none" });
    expect(m.requests[0]).not.toHaveProperty("model");
  });

  test("auto thinks when it answers from fetched data, and is told to check the fit (ADR-072)", async () => {
    const m = withModel({ model: "gpt-6.1-terra" }, mechanical);
    await m.autonomy.step({
      ...input({ ...node, reasoning: "auto" }),
      memory: { iteration: 1, memo: {}, feedback: [{ kind: "run_result", text: '[{"code":"64","name":"CFM"}]' }] },
    });
    expect(m.requests[0]).toMatchObject({ reasoning: "low" });
    expect(JSON.stringify(m.requests[0])).toContain("check that it fits what the user has told you");
  });

  describe("a fast model for replies that need no judgement (ADR-068)", () => {
    const fast = { ...node, reasoning: "auto" as const, fastModel: "openai:gpt-6-luna" };

    test("a greeting, the turn's first call, goes to the fast model", async () => {
      const m = withModel({ model: "gpt-6-luna" }, [said("السلام عليكم")]);
      const r = await m.autonomy.step(input(fast));
      expect(m.requests[0]).toMatchObject({ model: "openai:gpt-6-luna", reasoning: "none" });
      expect(r.iteration?.llm).toMatchObject({ model: "gpt-6-luna" });
    });

    test("a reply that needs judgement stays on the node's model", async () => {
      const m = withModel({}, [said("قارن لي بين CMRP و LEED")]);
      await m.autonomy.step(input(fast));
      expect(m.requests[0]).not.toHaveProperty("model");
    });

    test("a later call in the same turn, after data or a rejected reply, stays on the node's model", async () => {
      const m = withModel({}, [said("السلام عليكم")]);
      await m.autonomy.step({ ...input(fast), memory: { iteration: 1, memo: {}, feedback: [] } });
      expect(m.requests[0]).not.toHaveProperty("model");
    });

    test("only with automatic thinking: a fixed effort keeps one model", async () => {
      const m = withModel({}, [said("السلام عليكم")]);
      await m.autonomy.step(input({ ...fast, reasoning: "none" }));
      expect(m.requests[0]).not.toHaveProperty("model");
    });
  });

  test("a node without an effort asks for none, so the provider default stays", async () => {
    const m = withModel({ model: "gpt-6.1-sol" });
    const r = await m.autonomy.step(input(node));
    expect(m.requests[0]).not.toHaveProperty("reasoning");
    expect(r.iteration?.llm).not.toHaveProperty("reasoning");
  });
});
