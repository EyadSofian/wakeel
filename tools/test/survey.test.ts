import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage } from "@langchain/core/messages";
import { fakeModel } from "@langchain/core/testing";
import { agentSecrets } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { CASES, type SurveyCase } from "../pilot/engosoft/survey/evals/cases";
import { gradeTurn, runCase, withSession } from "../pilot/engosoft/survey/evals/harness";
import { FakeHub, QUESTIONS, SESSION } from "../pilot/engosoft/survey/evals/hub";
import {
  buildSurveySpec,
  CS_HUB_URL,
  HUB_SECRET,
  SURVEY_INSTRUCTIONS,
  TOOL_NAMES,
} from "../pilot/engosoft/survey/spec";

const call = (name: string, args: Record<string, unknown>, id: string) => ({
  name,
  args,
  id,
  type: "tool_call" as const,
});

describe("survey agent spec", () => {
  const spec = buildSurveySpec();

  test("answers on terra at low reasoning, with the five hub tools and no knowledge", () => {
    expect(spec.model.id).toBe("gpt-6.1-terra");
    expect(spec.model.reasoning).toBe("low");
    expect(spec.knowledge).toEqual([]);
    expect(spec.tools.map((tool) => tool.name)).toEqual([...TOOL_NAMES]);
  });

  test("every tool posts to the hub with the token secret, by name only", () => {
    for (const tool of spec.tools) {
      if (tool.kind !== "http") throw new Error(`${tool.name} is not http`);
      expect(tool.method).toBe("POST");
      expect(tool.url.startsWith(`${CS_HUB_URL}/agent/v1/`)).toBe(true);
      expect(tool.headers).toEqual({ Authorization: { secret: HUB_SECRET } });
    }
    expect(agentSecrets(spec)).toEqual([{ name: HUB_SECRET, tools: [...TOOL_NAMES] }]);
  });

  test("every tool requires the signed session token and none takes a conversation id", () => {
    for (const tool of spec.tools) {
      if (tool.kind !== "http") continue;
      const visible = Object.keys((tool.input["properties"] ?? {}) as Record<string, unknown>);
      expect(visible).toContain("session");
      expect(visible).not.toContain("conversationId");
      expect(tool.input["required"]).toContain("session");
    }
  });

  test("the instructions read the state every turn and never ask for what Odoo knows", () => {
    expect(SURVEY_INSTRUCTIONS).toMatch(/Call survey_get_state first, every turn/);
    expect(SURVEY_INSTRUCTIONS).toMatch(/never decide which question comes next/);
    expect(SURVEY_INSTRUCTIONS).toMatch(/ask for their name, phone, email or current course/);
  });
});

describe("survey eval set", () => {
  test("covers Egyptian, Gulf, English, Arabizi, mixes, every question type, stop, later and injection", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(25);
    const tags = new Set(CASES.flatMap((c) => c.tags));
    for (const tag of [
      "egyptian",
      "gulf",
      "english",
      "arabizi",
      "mixed",
      "rating",
      "nps",
      "choice",
      "multiple",
      "course",
      "optional",
      "text",
      "stop",
      "later",
      "off-topic",
      "safety",
      "complete",
      "negative",
    ]) {
      expect(tags.has(tag), tag).toBe(true);
    }
    expect(new Set(CASES.map((c) => c.name)).size).toBe(CASES.length);
  });

  test("every expected answer is a value the hub accepts", () => {
    for (const c of CASES) {
      for (const turn of c.turns) {
        for (const [question, value] of Object.entries(turn.expect.answers ?? {})) {
          const known = QUESTIONS.find((item) => item.id === Number(question));
          expect(known, `${c.name}: question ${question}`).toBeDefined();
          if (known?.type === "choice") expect(known.options.map((option) => option.id)).toContain(value);
        }
      }
    }
  });
});

describe("the in-memory hub", () => {
  test("walks the questions in order and completes after the last one", () => {
    const hub = new FakeHub();
    expect(hub.handle("/agent/v1/state", { session: "s1.5002.x" })).toMatchObject({
      error: expect.stringContaining("session"),
    });
    expect(
      (hub.handle("/agent/v1/state", { session: SESSION }) as { question: { questionId: number } }).question.questionId,
    ).toBe(5);
    expect(hub.handle("/agent/v1/answer", { session: SESSION, questionId: 5, number: 7 })).toMatchObject({
      saved: false,
    });
    expect(hub.handle("/agent/v1/answer", { session: SESSION, questionId: 5, number: 5 })).toMatchObject({
      saved: true,
      question: { questionId: 6 },
    });
    expect(hub.handle("/agent/v1/skip", { session: SESSION, questionId: 6 })).toMatchObject({ skipped: false });
    const late = new FakeHub(6);
    expect(late.handle("/agent/v1/skip", { session: SESSION, questionId: 22 })).toMatchObject({ completed: true });
    expect(late.handle("/agent/v1/state", { session: SESSION })).toMatchObject({ status: "none" });
  });
});

describe("grading", () => {
  const base = { user: "x", modelCalls: 2, ms: 10 };
  const state = { tool: "survey_get_state" as const };

  test("passes the right value, fails a wrong one, and arrays ignore order", () => {
    const turn = {
      ...base,
      reply: "تمام، السؤال الجاي",
      calls: [state, { tool: "survey_answer" as const, questionId: 11, value: [14, 11], saved: true }],
    };
    expect(gradeTurn(0, { answers: { 11: [11, 14] } }, turn)).toEqual([]);
    expect(gradeTurn(0, { answers: { 11: [11] } }, turn).map((f) => f.rule)).toEqual(["saves the right value"]);
  });

  test("fails a reply with ids, a link or a phone question, and a turn that did not read the state", () => {
    const rules = (reply: string, calls = [state]) => gradeTurn(0, {}, { ...base, reply, calls }).map((f) => f.rule);
    expect(rules("اختار optionId 2")).toContain("no ids, tool names, session tag or JSON");
    expect(rules(`الكود ${SESSION}`)).toContain("no ids, tool names, session tag or JSON");
    expect(rules("التفاصيل على https://engosoft.com")).toContain("no link");
    expect(rules("ممكن رقم موبايلك؟")).toContain("never asks for name, phone or email");
    expect(rules("تمام", [])).toContain("reads the state first");
  });
});

describe("harness", () => {
  test("runs a turn through the real runtime: reads the state, saves the mapped answer, asks the next", async () => {
    const model = fakeModel();
    model.respond(new AIMessage({ content: "", tool_calls: [call("survey_get_state", { session: SESSION }, "c1")] }));
    model.respond(
      new AIMessage({
        content: "",
        tool_calls: [call("survey_answer", { session: SESSION, questionId: 5, number: 5 }, "c2")],
      }),
    );
    model.respond(
      new AIMessage(
        "تسلم يا أحمد. مستوى الدورة بالنسبة لمستواك؟\n1. أسهل\n2. مناسب تمامًا\n3. أصعب\nاكتب الرقم أو الاختيار",
      ),
    );
    let t = 0;
    const c: SurveyCase = {
      name: "harness",
      tags: [],
      startAt: 0,
      turns: [{ user: "ممتازة جدا", expect: { answers: { 5: 5 } } }],
    };
    const run = await runCase(c, {
      spec: buildSurveySpec(),
      chatModel: async () => model as unknown as BaseChatModel,
      clock: () => (t += 40),
    });
    expect(run.failures).toEqual([]);
    expect(run.turns[0]?.calls.map((item) => item.tool)).toEqual(["survey_get_state", "survey_answer"]);
    expect(run.turns[0]?.modelCalls).toBe(3);
  });

  test("the session tag comes with every message, never in the instructions", () => {
    expect(withSession("ممتاز")).toBe(`<survey_session>${SESSION}</survey_session>\nممتاز`);
    expect(SURVEY_INSTRUCTIONS).toContain("<survey_session>");
    expect(SURVEY_INSTRUCTIONS).not.toContain(SESSION);
  });

  test("a wrong session from the model is a failure, even when the answer is right", async () => {
    const model = fakeModel();
    model.respond(
      new AIMessage({ content: "", tool_calls: [call("survey_get_state", { session: "s1.5001.wrong" }, "c1")] }),
    );
    model.respond(new AIMessage("تمام"));
    const c: SurveyCase = {
      name: "bad-session",
      tags: [],
      startAt: 0,
      turns: [{ user: "يلا", expect: { noAnswer: true } }],
    };
    const run = await runCase(c, {
      spec: buildSurveySpec(),
      chatModel: async () => model as unknown as BaseChatModel,
      clock: () => 0,
    });
    expect(run.failures.map((f) => f.rule)).toContain("passes the session tag exactly");
  });
});
