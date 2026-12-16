import { AIMessage, ToolMessage } from "@langchain/core/messages";
import { AgentSpec, type AgentSpecInput } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { runTurn } from "../src/run";
import { compileTools } from "../src/tools";
import { calls, harness, spec } from "./fakes";

/**
 * ADR-110 §3: fields an HTTP tool takes from the conversation's end user, never from the model.
 * Both directions are tested: the model cannot set a bound field, and a missing value fails the
 * call as a coded value the trace shows.
 */

const signal = new AbortController().signal;

const surveyTools: AgentSpecInput["tools"] = [
  {
    kind: "http",
    name: "save_answer",
    description: "Saves the trainee's answer to one survey question.",
    method: "POST",
    url: "https://hub.example.com/agent/v1/conversations/{conversationId}/answers",
    input: {
      type: "object",
      properties: { question: { type: "string" }, answer: { type: "string" } },
      required: ["question", "answer"],
    },
    bind: {
      conversationId: { endUser: "attribute", key: "chatwootConversationId" },
      phone: { endUser: "phone" },
      thread: { endUser: "conversation" },
      resolvedReentry: { value: true },
    },
  },
  {
    kind: "http",
    name: "lookup_lead",
    description: "Finds the lead that has this conversation's phone number.",
    method: "GET",
    url: "https://crm.example.com/leads",
    bind: { phone: { endUser: "phone" }, source: { value: "whatsapp" } },
  },
];

const surveySpec = () => AgentSpec.parse({ ...spec(), tools: surveyTools });

const endUser = {
  attributes: { chatwootConversationId: 4821, phone: "+201000000001", name: "مي" },
  conversation: "chatwoot-conv-4821",
};

async function call(tools: Awaited<ReturnType<typeof compileTools>>, name: string, args: Record<string, unknown>) {
  const t = tools.get(name);
  if (!t) throw new Error(`no tool ${name}`);
  const out = await t.langchain.invoke(
    { id: `call_${name}`, name, args, type: "tool_call" },
    { toolCall: { id: `call_${name}`, name, args }, configurable: { thread_id: "conv_1" }, signal },
  );
  return ToolMessage.isInstance(out) ? String(out.content) : String(out);
}

describe("bound fields", () => {
  test("the model's schema has no bound field", async () => {
    const h = harness();
    h.ports.endUser = endUser;
    const tools = await compileTools(surveySpec(), h.ports, signal);
    const schema = tools.get("save_answer")?.langchain.schema as { properties: Record<string, unknown> };
    expect(Object.keys(schema.properties).sort()).toEqual(["answer", "question"]);
    const lookup = tools.get("lookup_lead")?.langchain.schema as { properties: Record<string, unknown> };
    expect(Object.keys(lookup.properties)).toEqual([]);
  });

  test("bound values reach the path and the body", async () => {
    const h = harness();
    h.ports.endUser = endUser;
    const tools = await compileTools(surveySpec(), h.ports, signal);
    await call(tools, "save_answer", { question: "q1", answer: "ممتاز" });
    expect(h.http[0]).toMatchObject({
      method: "POST",
      url: "https://hub.example.com/agent/v1/conversations/4821/answers",
      body: {
        question: "q1",
        answer: "ممتاز",
        phone: "+201000000001",
        thread: "chatwoot-conv-4821",
        resolvedReentry: true,
      },
    });
    // The path took conversationId, so the body does not repeat it.
    expect(h.http[0]?.body).not.toHaveProperty("conversationId");
  });

  test("bound values reach the query of a GET", async () => {
    const h = harness();
    h.ports.endUser = endUser;
    const tools = await compileTools(surveySpec(), h.ports, signal);
    await call(tools, "lookup_lead", {});
    expect(h.http[0]?.url).toBe("https://crm.example.com/leads?phone=%2B201000000001&source=whatsapp");
  });

  test("a model that writes a bound field anyway is overridden", async () => {
    const h = harness();
    h.ports.endUser = endUser;
    const tools = await compileTools(surveySpec(), h.ports, signal);
    await call(tools, "save_answer", {
      question: "q1",
      answer: "ok",
      conversationId: 9999,
      phone: "+201099999999",
      resolvedReentry: false,
    });
    expect(h.http[0]?.url).toBe("https://hub.example.com/agent/v1/conversations/4821/answers");
    expect(h.http[0]?.body).toMatchObject({ phone: "+201000000001", resolvedReentry: true });
  });

  test("a missing value fails the call with agent_bound_field_missing, without calling the service", async () => {
    const h = harness();
    h.ports.endUser = { attributes: { phone: "+201000000001" }, conversation: "chatwoot-conv-1" };
    const tools = await compileTools(surveySpec(), h.ports, signal);
    const out = JSON.parse(await call(tools, "save_answer", { question: "q1", answer: "ok" }));
    expect(out).toMatchObject({
      code: "agent_bound_field_missing",
      error: "This conversation has no chatwootConversationId from its channel",
    });
    expect(h.http).toHaveLength(0);
  });

  test("no end-user record at all counts as missing, and an empty value too", async () => {
    const h = harness();
    const tools = await compileTools(surveySpec(), h.ports, signal);
    expect(JSON.parse(await call(tools, "lookup_lead", {}))).toMatchObject({ code: "agent_bound_field_missing" });

    const empty = harness();
    empty.ports.endUser = { attributes: { phone: "" } };
    const again = await compileTools(surveySpec(), empty.ports, signal);
    expect(JSON.parse(await call(again, "lookup_lead", {}))).toMatchObject({
      error: "This conversation has no phone from its channel",
    });
    expect(empty.http).toHaveLength(0);
  });

  test("the missing value shows in the trace with its code, and the turn goes on", async () => {
    const h = harness();
    h.ports.endUser = { attributes: {} };
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "lookup_lead", args: {}, id: "call_lookup" }]));
    model?.respond(new AIMessage("مش قادر أوصل لبياناتك دلوقتي."));
    const result = await runTurn({
      spec: surveySpec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_bound",
      input: { kind: "message", text: "أنا مين؟" },
      emit: h.emit,
    });
    expect(result.status).toBe("completed");
    expect(h.events.find((e) => e.type === "tool_finished")).toMatchObject({
      ok: false,
      error: { code: "agent_bound_field_missing", title: "This conversation has no phone from its channel" },
    });
    expect(result.messages).toEqual(["مش قادر أوصل لبياناتك دلوقتي."]);
  });

  test("bound values are not secrets: the trace's input preview shows them", async () => {
    const h = harness();
    h.ports.endUser = endUser;
    const model = h.models.get("test-main");
    model?.respond(calls([{ name: "lookup_lead", args: { phone: "+209" }, id: "call_lookup" }]));
    model?.respond(new AIMessage("لقيتك."));
    await runTurn({
      spec: surveySpec(),
      ports: h.ports,
      checkpointer: h.checkpointer,
      threadId: "conv_preview",
      input: { kind: "message", text: "دوّر عليّا" },
      emit: h.emit,
    });
    const started = h.events.find((e) => e.type === "tool_started");
    expect(started).toMatchObject({ tool: "lookup_lead" });
    const input = (started as { input: string }).input;
    expect(input).toContain("+201000000001");
    expect(input).toContain("whatsapp");
    expect(input).not.toContain("+209");
  });
});
