import { AIMessage } from "@langchain/core/messages";
import { describe, expect, test } from "vitest";
import { runTurn } from "../src/run";
import { calls, harness, spec } from "./fakes";

/**
 * ADR-110 §4 (ADR-073's lesson): with `model.fast`, a turn whose message is only small talk has its
 * first model call on the fast model with no tools bound, so it can greet but never state a fact or
 * call a tool. Anything else goes to the agent's model. Arabic (MSA, Egyptian, Gulf) and English.
 */

const withFast = () => spec({ model: { id: "test-main", fast: "test-fast" } });

async function turn(text: string, s = withFast()) {
  const h = harness();
  const fast = h.model("test-fast");
  const main = h.model("test-main");
  // What the fast model is given to call: it must be nothing.
  const bound: string[][] = [];
  const bindTools = fast.bindTools.bind(fast);
  fast.bindTools = ((tools: { name?: string }[]) => {
    bound.push(tools.map((t) => String(t.name)));
    return bindTools(tools as never);
  }) as typeof fast.bindTools;
  fast.respond(new AIMessage("أهلاً بيك، أقدر أساعدك في إيه؟"));
  main.respond(new AIMessage("ردّ النموذج الأساسي."));
  const result = await runTurn({
    spec: s,
    ports: h.ports,
    checkpointer: h.checkpointer,
    threadId: "conv_fast",
    input: { kind: "message", text },
    emit: h.emit,
  });
  return { h, fast, main, result, bound };
}

describe("the fast model", () => {
  test.each([
    "السلام عليكم",
    "أهلاً",
    "ازيك عامل ايه",
    "هلا والله",
    "شلونك",
    "يعطيك العافية",
    "متشكر جدا يا ماجد",
    "Hi",
    "thank you",
    "My name is Sara",
  ])("small talk goes to the fast model with no tools: %s", async (text) => {
    const { fast, main, result, bound } = await turn(text);
    expect(result.status).toBe("completed");
    expect(fast.calls).toHaveLength(1);
    expect(main.calls).toHaveLength(0);
    expect(bound.flat()).toEqual([]);
    expect(result.messages).toEqual(["أهلاً بيك، أقدر أساعدك في إيه؟"]);
  });

  test.each([
    "عندكم كورس ريفيت؟",
    "بكام كورس البريمافيرا؟",
    "وش الأفضل لي؟",
    "تمام",
    "اسمي أحمد وعايز كورس ريفيت",
    "hi, how much is PMP?",
  ])("anything else goes to the agent's model: %s", async (text) => {
    const { fast, main, result } = await turn(text);
    expect(fast.calls).toHaveLength(0);
    expect(main.calls).toHaveLength(1);
    expect(result.messages).toEqual(["ردّ النموذج الأساسي."]);
  });

  test("an agent without fast answers small talk on its own model", async () => {
    const { fast, main } = await turn("السلام عليكم", spec());
    expect(fast.calls).toHaveLength(0);
    expect(main.calls).toHaveLength(1);
  });

  test("the run events name the model that answered", async () => {
    const { h } = await turn("السلام عليكم");
    expect(h.events.find((e) => e.type === "step_started")).toMatchObject({ model: "test-fast" });
  });

  test("only the first call of a small-talk turn is fast; a question later in the thread is not", async () => {
    const h = harness();
    const fast = h.model("test-fast");
    const main = h.model("test-main");
    fast.respond(new AIMessage("أهلاً."));
    main.respond(calls([{ name: "search_courses", args: { query: "Revit" }, id: "c1" }]));
    main.respond(new AIMessage("كورس Revit مدته 40 ساعة."));
    const base = { spec: withFast(), ports: h.ports, checkpointer: h.checkpointer, threadId: "conv_two", emit: h.emit };
    await runTurn({ ...base, input: { kind: "message", text: "أهلاً" } });
    const second = await runTurn({ ...base, input: { kind: "message", text: "كورس Revit مدته قد إيه؟" } });
    expect(fast.calls).toHaveLength(1);
    expect(main.calls).toHaveLength(2);
    expect(second.messages.at(-1)).toBe("كورس Revit مدته 40 ساعة.");
  });
});
