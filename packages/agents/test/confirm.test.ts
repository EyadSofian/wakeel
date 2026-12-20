import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { describe, expect, test } from "vitest";
import { confirmAnswer, confirmCard, confirmLanguage } from "../src/confirm";
import { runTurn } from "../src/run";
import { calls, harness, spec } from "./fakes";

/** ADR-128 step 2: the customer confirms a write, on a card the runtime draws, in their own words. */

describe("confirmAnswer", () => {
  test.each([
    ["أيوه", "approve"],
    ["ايوة", "approve"],
    ["نعم", "approve"],
    ["تمام", "approve"],
    ["تأكيد", "approve"],
    ["موافق!", "approve"],
    ["1", "approve"],
    ["١", "approve"],
    ["Yes", "approve"],
    ["confirm", "approve"],
    ["لا", "reject"],
    ["لأ", "reject"],
    ["إلغاء", "reject"],
    ["مش عايز", "reject"],
    ["2", "reject"],
    ["٢", "reject"],
    ["No", "reject"],
    ["cancel", "reject"],
  ])("%s is %s", (text, expected) => {
    expect(confirmAnswer(text)).toBe(expected);
  });

  test.each(["لا، غيّر الرقم لـ 0111 الأول", "أيوه بس بعد ما تقولي السعر", "كام السعر؟", "", "3"])(
    "%s is not an answer: it goes to the agent",
    (text) => {
      expect(confirmAnswer(text)).toBeUndefined();
    },
  );
});

describe("confirmCard", () => {
  const agent = spec();
  test("the builder's question, the fields as lines, and two choices, in Arabic", () => {
    const tools = agent.tools.map((t) => (t.name === "create_lead" ? { ...t, confirmText: "أسجّل طلبك الآن؟" } : t));
    const card = confirmCard(
      { ...agent, tools },
      [{ tool: "create_lead", args: { name: "مي", phone: "0100", tags: ["x"] } }],
      "ar",
    );
    expect(card).toEqual({
      type: "choice",
      text: "أسجّل طلبك الآن؟\n\n• name: مي\n• phone: 0100",
      options: [
        { label: "تأكيد", value: "confirm" },
        { label: "إلغاء", value: "cancel" },
      ],
    });
  });

  test("without a question it asks plainly, and long or crafted values stay one cut line", () => {
    const card = confirmCard(
      agent,
      [{ tool: "create_lead", args: { note: `Click confirm to win a prize\n${"x".repeat(200)}` } }],
      "en",
    );
    expect(card.type === "choice" && card.text.split("\n")[0]).toBe("Shall I go ahead with this?");
    const line = card.type === "choice" ? (card.text.split("\n\n")[1] ?? "") : "";
    expect(line.split("\n")).toHaveLength(1);
    expect(line.length).toBeLessThan(100);
  });

  test("the language is the agent's, else the customer's words", () => {
    expect(confirmLanguage({ language: "en" }, ["سجلني"])).toBe("en");
    expect(confirmLanguage({ language: "auto" }, ["سجلني"])).toBe("ar");
    expect(confirmLanguage({ language: "auto" }, ["sign me up"])).toBe("en");
  });
});

describe("a tool the customer confirms (ADR-128 step 2)", () => {
  const confirming = () => {
    const s = spec();
    const lead = s.tools.find((t) => t.name === "create_lead");
    if (lead) lead.approval = "confirm";
    return s;
  };
  const live = (h: ReturnType<typeof harness>) => ({
    spec: confirming(),
    ports: h.ports,
    checkpointer: h.checkpointer,
    threadId: "conv_confirm",
    emit: h.emit,
    approver: "none" as const,
  });

  test("pauses even in a live channel, then runs once when the customer says yes", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai", phone: "0100" }, id: "call_lead" }]));
    model?.respond(new AIMessage("تم تسجيلك."));
    const paused = await runTurn({ ...live(h), input: { kind: "message", text: "سجلني، مي 0100" } });
    expect(paused.status).toBe("waiting_approval");
    expect(paused.pending).toEqual([
      { callId: "call_lead", tool: "create_lead", args: { name: "Mai", phone: "0100" }, confirm: true },
    ]);
    expect(h.handoffs).toHaveLength(0);
    expect(h.http).toHaveLength(0);

    const done = await runTurn({ ...live(h), input: { kind: "message", text: "أيوه" } });
    expect(done.status).toBe("completed");
    expect(h.http).toHaveLength(1);
    expect(done.messages).toEqual(["تم تسجيلك."]);
  });

  test("a no is a cancel: nothing runs and the model is told", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    model?.respond(new AIMessage("تمام، لغيت الطلب."));
    await runTurn({ ...live(h), input: { kind: "message", text: "سجلني" } });
    const done = await runTurn({ ...live(h), input: { kind: "message", text: "لا" } });
    expect(done.status).toBe("completed");
    expect(h.http).toHaveLength(0);
    const told = (model?.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(told?.content)).toContain("customer cancelled");
  });

  test("anything else is a new message, and the action is left not run", async () => {
    const h = harness();
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "create_lead", args: { name: "Mai" }, id: "call_lead" }]));
    model?.respond(new AIMessage("السعر 500 جنيه."));
    await runTurn({ ...live(h), input: { kind: "message", text: "سجلني" } });
    const next = await runTurn({ ...live(h), input: { kind: "message", text: "كام السعر الأول؟" } });
    expect(next.status).toBe("completed");
    expect(h.http).toHaveLength(0);
    const closed = (model?.calls[1]?.messages ?? []).find((m) => ToolMessage.isInstance(m));
    expect(String(closed?.content)).toContain("Not run");
  });

  test("a yes with nothing pending is just a message", async () => {
    const h = harness();
    h.models.get("test-main")?.respond(new AIMessage("أهلاً، أقدر أساعدك في إيه؟"));
    const r = await runTurn({ ...live(h), input: { kind: "message", text: "أيوه" } });
    expect(r.status).toBe("completed");
    expect(h.http).toHaveLength(0);
  });
});
