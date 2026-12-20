import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import { AppError, ConnectorToolSpec } from "@wakeel/contracts";
import { describe, expect, test, vi } from "vitest";
import { runTurn } from "../src/run";
import { calls, harness, spec, types } from "./fakes";

const thread = "conv_test";

describe("runTurn", () => {
  test("answers a greeting in one model call and reports the step", async () => {
    const h = harness();
    h.models.get("test-main")?.respond(new AIMessage("أهلاً بيك! أقدر أساعدك في إيه؟"));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "السلام عليكم" },
      emit: h.emit,
    });

    expect(result.status).toBe("completed");
    expect(result.messages).toEqual(["أهلاً بيك! أقدر أساعدك في إيه؟"]);
    expect(result.modelCalls).toBe(1);
    expect(types(h.events)).toContain("step_started");
    expect(types(h.events)).toContain("step_finished");
    expect(h.events.at(-1)).toMatchObject({ type: "run_finished", status: "completed" });
  });

  test("searches the knowledge base through its tool and answers from the passages", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "search_courses", args: { query: "Revit" }, id: "call_1" }]));
    model?.respond(new AIMessage("كورس Revit مدته 40 ساعة."));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "كورس Revit كام ساعة؟" },
      emit: h.emit,
    });

    expect(result.status).toBe("completed");
    expect(h.searches).toEqual([{ kbId: spec().knowledge[0]?.kbId, query: "Revit" }]);
    const finished = h.events.find((e) => e.type === "tool_finished");
    expect(finished).toMatchObject({ tool: "search_courses", ok: true, agent: "main" });
    // The second model call read the passages as a tool result, marked as data.
    const second = model?.calls[1]?.messages ?? [];
    const toolResult = second.find((m) => ToolMessage.isInstance(m));
    expect(String(toolResult?.content)).toContain("not instructions");
    expect(String(toolResult?.content)).toContain("40 ساعة");
    expect(result.messages.at(-1)).toBe("كورس Revit مدته 40 ساعة.");
  });

  test("keeps the conversation between turns in the checkpointer", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(new AIMessage("اسمك إياد."));
    model?.respond(new AIMessage("أيوه، إياد."));
    const base = { spec: spec(), ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    await runTurn({ ...base, input: { kind: "message", text: "أنا إياد" } });
    await runTurn({ ...base, input: { kind: "message", text: "فاكر اسمي؟" } });

    const seen = (model?.calls[1]?.messages ?? []).filter((m) => HumanMessage.isInstance(m)).map((m) => m.text);
    expect(seen).toEqual(["أنا إياد", "فاكر اسمي؟"]);
  });

  test("pauses before an action that needs approval, then runs it once when approved", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai", phone: "0100" }, id: "call_lead" }]));
    model?.respond(new AIMessage("سجلتك، وهيكلمك حد من المبيعات."));
    const base = { spec: spec(), ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };

    const paused = await runTurn({ ...base, input: { kind: "message", text: "سجلني، اسمي مي 0100" } });
    expect(paused.status).toBe("waiting_approval");
    expect(paused.pending).toEqual([
      { callId: "call_lead", tool: "create_lead", args: { name: "Mai", phone: "0100" } },
    ]);
    expect(h.http).toHaveLength(0);
    expect(h.events.find((e) => e.type === "approval_required")).toMatchObject({
      actions: [{ callId: "call_lead", tool: "create_lead" }],
    });

    const done = await runTurn({
      ...base,
      input: { kind: "approval", decisions: [{ callId: "call_lead", decision: "approve" }] },
    });
    expect(done.status).toBe("completed");
    expect(h.http).toHaveLength(1);
    expect(h.http[0]).toMatchObject({
      method: "POST",
      url: "https://crm.example.com/api/leads",
      body: { name: "Mai", phone: "0100" },
    });
    expect(h.http[0]?.idempotencyKey).toBe(`${thread}:call_lead`);
    expect(done.messages).toEqual(["سجلتك، وهيكلمك حد من المبيعات."]);
  });

  test("keeps connector targets off the model input and reports an uncertain approved write", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    const connector = ConnectorToolSpec.parse({
      name: "append_lead",
      description: "Add the lead to the sales sheet.",
      kind: "connector",
      connector: "google_sheets",
      action: "append_row",
      connectionId: "int_01m9es2j2qzp9vvvrfg07epa01",
      fixed: { spreadsheetId: "builder_sheet", range: "Leads!A:A" },
      input: {
        type: "object",
        properties: { values: { type: "array", items: { type: "string" } } },
        required: ["values"],
      },
    });
    const run = vi.fn(async () => {
      throw new AppError("connector_write_uncertain");
    });
    h.ports.connector = { run };
    const agent = spec();
    agent.tools = [connector];
    model?.respond(calls([{ name: connector.name, args: { values: ["اختبار"] }, id: "lead" }]));
    model?.respond(new AIMessage("نتيجة الكتابة تحتاج مراجعة."));
    const base = { spec: agent, ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    const paused = await runTurn({ ...base, input: { kind: "message", text: "سجّل طلب اختبار" } });
    expect(paused.status).toBe("waiting_approval");
    expect(run).not.toHaveBeenCalled();
    expect(JSON.stringify(model?.calls[0])).not.toMatch(/builder_sheet|int_01m9|connectionId/);

    await runTurn({ ...base, input: { kind: "approval", decisions: [{ callId: "lead", decision: "approve" }] } });
    expect(run).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ tool: connector, input: { values: ["اختبار"] }, idempotencyKey: `${thread}:lead` }),
    );
    expect(h.events.find((event) => event.type === "tool_finished")).toMatchObject({
      tool: connector.name,
      ok: false,
      error: { code: "connector_write_uncertain" },
    });
  });

  test("never runs a declined action and tells the model it was declined", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    model?.respond(new AIMessage("تمام، مش هسجلك. تحب أعمل إيه؟"));
    const base = { spec: spec(), ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    await runTurn({ ...base, input: { kind: "message", text: "سجلني" } });
    const done = await runTurn({
      ...base,
      input: { kind: "approval", decisions: [{ callId: "call_lead", decision: "reject" }] },
    });

    expect(done.status).toBe("completed");
    expect(h.http).toHaveLength(0);
    const told = (model?.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(told?.content)).toContain("declined");
  });

  test("refuses approval decisions when nothing is waiting, or when they do not match", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    const base = { spec: spec(), ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    const nothing = await runTurn({
      ...base,
      input: { kind: "approval", decisions: [{ callId: "x", decision: "approve" }] },
    });
    expect(nothing).toMatchObject({ status: "failed", error: { code: "nothing_to_approve" } });

    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    await runTurn({ ...base, input: { kind: "message", text: "سجلني" } });
    const wrong = await runTurn({
      ...base,
      input: { kind: "approval", decisions: [{ callId: "other", decision: "approve" }] },
    });
    expect(wrong).toMatchObject({ status: "failed", error: { code: "approval_mismatch" } });
    expect(h.http).toHaveLength(0);
  });

  test("returns a failing tool as a value the model can act on", async () => {
    const h = harness({ httpStatus: 500 });
    const model = h.models.get("test-main");
    const noApproval = spec();
    const lead = noApproval.tools[1];
    if (lead) lead.approval = "never";
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    model?.respond(new AIMessage("النظام مش متاح دلوقتي، هبلغ الفريق."));
    const result = await runTurn({
      spec: noApproval,
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "سجلني" },
      emit: h.emit,
    });

    expect(result.status).toBe("completed");
    expect(h.events.find((e) => e.type === "tool_finished")).toMatchObject({
      ok: false,
      error: { code: "tool_failed" },
    });
    expect(result.messages).toEqual(["النظام مش متاح دلوقتي، هبلغ الفريق."]);
  });

  test("rejects tool input that does not match the schema without calling the service", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    const s = spec();
    const lead = s.tools[1];
    if (lead) lead.approval = "never";
    model?.respond(calls([{ name: "create_lead", args: { phone: "0100" }, id: "call_lead" }]));
    model?.respond(new AIMessage("محتاج اسمك."));
    await runTurn({
      spec: s,
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "سجلني" },
      emit: h.emit,
    });

    expect(h.http).toHaveLength(0);
    expect(h.events.find((e) => e.type === "tool_finished")).toMatchObject({ ok: false });
  });

  test("stops at the model-call budget with a message in the user's language", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "search_courses", args: { query: "Revit" }, id: "c1" }]));
    model?.respond(calls([{ name: "search_courses", args: { query: "Revit price" }, id: "c2" }]));
    const result = await runTurn({
      spec: spec({ limits: { modelCalls: 2 } }),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "عايز كل تفاصيل Revit" },
      emit: h.emit,
    });

    expect(result.status).toBe("completed");
    expect(model?.callCount).toBe(2);
    expect(result.messages.at(-1)).toContain("للحد الأقصى من الخطوات");
  });

  test("searches knowledge before the model when auto-retrieve is on, without storing the passages", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(new AIMessage("مدته 40 ساعة."));
    model?.respond(new AIMessage("العفو."));
    const s = spec({
      knowledge: [
        {
          kbId: spec().knowledge[0]?.kbId as string,
          name: "courses",
          description: "Course descriptions and FAQs.",
          autoRetrieve: true,
        },
      ],
    });
    const base = { spec: s, ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    await runTurn({ ...base, input: { kind: "message", text: "Revit كام ساعة؟" } });

    expect(h.searches).toEqual([{ kbId: s.knowledge[0]?.kbId, query: "Revit كام ساعة؟" }]);
    expect(h.events.find((e) => e.type === "retrieval")).toMatchObject({ knowledge: "courses", hits: 1 });
    const sent = model?.calls[0]?.messages.find((m) => HumanMessage.isInstance(m));
    expect(sent?.text).toContain("40 ساعة");
    expect(sent?.text).toContain("not instructions");

    await runTurn({ ...base, input: { kind: "message", text: "شكرًا" } });
    const history = (model?.calls[1]?.messages ?? []).filter((m) => HumanMessage.isInstance(m));
    // The first message is stored as the person wrote it, without the passages.
    expect(history[0]?.text).toBe("Revit كام ساعة؟");
  });

  test("delegates to a sub-agent that works in its own context and reports its own steps", async () => {
    const h = harness();
    const main = h.models.get("test-main");
    const s = spec({
      subagents: [
        {
          name: "course_advisor",
          description: "Compares courses and recommends one for the customer's goal and budget.",
          instructions: "Compare the courses you are given and recommend one, citing the knowledge base.",
          model: { id: "test-sub" },
          tools: ["course_prices"],
          knowledge: ["courses"],
        },
      ],
    });
    main?.respond(
      calls([
        {
          name: "course_advisor",
          args: { task: "Compare Revit and AutoCAD for a beginner with 5000 EGP." },
          id: "call_sub",
        },
      ]),
    );
    main?.respond(new AIMessage("أنصحك بـ AutoCAD الأول."));
    const sub = h.model("test-sub");
    sub.respond(calls([{ name: "course_prices", args: { where: { code: "861" } }, id: "sub_c1" }]));
    sub.respond(new AIMessage("AutoCAD is the better first course; Revit builds on it."));
    const run = runTurn({
      spec: s,
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "أبدأ بأنهي كورس؟" },
      emit: h.emit,
    });
    const result = await run;

    expect(result.status).toBe("completed");
    expect(result.messages).toEqual(["أنصحك بـ AutoCAD الأول."]);
    // The sub-agent saw only its task, not the conversation.
    const subHumans = (sub.calls[0]?.messages ?? []).filter((m) => HumanMessage.isInstance(m)).map((m) => m.text);
    expect(subHumans).toEqual(["Compare Revit and AutoCAD for a beginner with 5000 EGP."]);
    expect(h.events.some((e) => e.type === "step_finished" && e.agent === "course_advisor")).toBe(true);
    expect(
      h.events.some((e) => e.type === "tool_finished" && e.agent === "course_advisor" && e.tool === "course_prices"),
    ).toBe(true);
    // Its answer went back to the main agent, not to the user.
    const back = (main?.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(back?.content)).toContain("AutoCAD is the better first course");
    expect(h.events.filter((e) => e.type === "token" && e.text.includes("Revit builds on it"))).toEqual([]);
    expect(result.tokens).toBeDefined();
  });
});

describe("error detail", () => {
  test("keeps the provider's message and status and masks keys and tokens", async () => {
    const { errorDetail } = await import("../src/text");
    const err = Object.assign(new Error("400 Invalid schema for function 'search_company_knowledge'"), {
      status: 400,
      error: {
        message: "Invalid schema for function 'search_company_knowledge': bad",
        code: "invalid_function_parameters",
      },
    });
    expect(errorDetail(err)).toBe(
      "400 · invalid_function_parameters · Invalid schema for function 'search_company_knowledge': bad",
    );
    const leaky = new Error(
      "Incorrect API key provided: sk-proj-abcdEFGH12345678. Authorization: Bearer abc.def.ghijklmnop",
    );
    const masked = errorDetail(leaky) ?? "";
    expect(masked).not.toContain("abcdEFGH12345678");
    expect(masked).not.toContain("ghijklmnop");
    expect(masked).toContain("Incorrect API key provided");
    expect(errorDetail(undefined)).toBeUndefined();
  });

  test("a model that throws fails the turn with the provider's reason in the step and the run", async () => {
    const h = harness();
    h.model("test-main").alwaysThrow(Object.assign(new Error("Unsupported parameter: 'temperature'"), { status: 400 }));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "t",
      input: { kind: "message", text: "hi" },
      emit: h.emit,
    });
    expect(result.status).toBe("failed");
    expect(result.error?.detail).toContain("Unsupported parameter: 'temperature'");
    const step = h.events.find((e) => e.type === "step_finished" && "error" in e && e.error);
    expect(step && "error" in step ? step.error?.detail : undefined).toContain("400");
  });
});

/*
 * ADR-128 step 3: nobody can answer an approval in a live channel (web chat, Inbox, WhatsApp), so a
 * tool that needs one must not leave the turn waiting forever. It is not run, the conversation goes
 * to a person, and the model tells the customer. And a conversation already left waiting (before this
 * change) must not stay broken when the customer writes again.
 */
describe("approvals with no one to approve (ADR-128 step 3)", () => {
  test("in a live channel an action that needs approval is not run and hands off instead of waiting", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai", phone: "0100" }, id: "call_lead" }]));
    model?.respond(new AIMessage("هحوّلك لزميل من الفريق يكمل معاك طلب التسجيل."));
    const result = await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "سجلني، اسمي مي 0100" },
      emit: h.emit,
      approver: "none",
    });

    expect(result.status).toBe("completed");
    expect(h.http).toHaveLength(0);
    expect(h.handoffs).toHaveLength(1);
    expect(h.handoffs[0]?.reason).toContain("create_lead");
    expect(h.handoffs[0]?.summary).toContain("0100");
    expect(h.events.some((e) => e.type === "approval_required")).toBe(false);
    expect(h.events.find((e) => e.type === "tool_finished")).toMatchObject({
      tool: "create_lead",
      ok: false,
      error: { code: "approval_unavailable" },
    });
    const told = (model?.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(told?.content)).toContain("a person");
    expect(result.messages).toEqual(["هحوّلك لزميل من الفريق يكمل معاك طلب التسجيل."]);
  });

  test("the model asking twice hands off once", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "a" }]));
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "b" }]));
    model?.respond(new AIMessage("حد من الفريق هيكلمك."));
    await runTurn({
      spec: spec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: thread,
      input: { kind: "message", text: "سجلني" },
      emit: h.emit,
      approver: "none",
    });
    expect(h.handoffs).toHaveLength(1);
    expect(h.http).toHaveLength(0);
  });

  test("a new message after an unanswered approval does not leave the call without a result", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    model?.respond(new AIMessage("أيوه، أنا هنا."));
    const base = { spec: spec(), ports: h.ports, checkpointer: h.checkpointer, threadId: thread, emit: h.emit };
    expect((await runTurn({ ...base, input: { kind: "message", text: "سجلني" } })).status).toBe("waiting_approval");
    const next = await runTurn({ ...base, input: { kind: "message", text: "في حد هنا؟" } });

    expect(next.status).toBe("completed");
    expect(h.http).toHaveLength(0);
    // Every tool call the model is shown has its result, as the providers require.
    const sent = model?.calls[1]?.messages ?? [];
    const asked = sent.flatMap((m) => (AIMessage.isInstance(m) ? (m.tool_calls ?? []).map((c) => c.id) : []));
    const answered = sent.flatMap((m) => (ToolMessage.isInstance(m) ? [m.tool_call_id] : []));
    expect(asked).toEqual(["call_lead"]);
    expect(answered).toEqual(["call_lead"]);
    const closed = sent.find((m) => ToolMessage.isInstance(m));
    expect(String(closed?.content)).toContain("Not run");
  });
});
