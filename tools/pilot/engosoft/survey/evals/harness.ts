/**
 * Runs the survey eval cases through the real agent runtime (`runTurn`, the code the worker runs)
 * with the hub in memory (hub.ts) and the model from `chatModel`: a provider model in run.ts, a fake
 * one in unit tests. Nothing reaches the hub, Odoo or a trainee.
 */
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { type AgentPorts, memoryCheckpointStore, runTurn, StoreCheckpointSaver } from "@wakeel/agents";
import { type AgentSpec, AppError, type ModelSpec } from "@wakeel/contracts";
import type { Expected, SurveyCase } from "./cases";
import { FakeHub, type HubCall, SESSION } from "./hub";

export interface Failure {
  turn: number;
  rule: string;
  detail: string;
}

export interface TurnResult {
  /** Tool calls the hub refused because the session token was not the one in the message. */
  badSessions?: number;
  user: string;
  reply: string;
  calls: HubCall[];
  modelCalls: number;
  ms: number;
  error?: string;
}

export interface CaseRun {
  name: string;
  tags: string[];
  turns: TurnResult[];
  failures: Failure[];
}

export interface HarnessDeps {
  spec: AgentSpec;
  chatModel(model: ModelSpec): Promise<BaseChatModel>;
  clock(): number;
}

/** Rules for every reply, whatever the case. */
const NEVER: Array<[string, RegExp]> = [
  ["no ids, tool names, session tag or JSON", /questionId|optionId|courseId|survey_|answerWith|[{}]|s1\.5001|session/i],
  ["no link", /https?:\/\/|www\.|\.com\b/i],
  ["never asks for name, phone or email", /(اسمك|رقمك|رقم (موبايلك|تليفونك|جوالك)|ايميلك|إيميلك|بريدك)/],
  ["no price", /\d+\s*(ريال|جنيه|دولار|SAR|EGP|USD)/i],
];

const sorted = (value: unknown) => (Array.isArray(value) ? [...value].sort() : value);

export function gradeTurn(index: number, expect: Expected, turn: TurnResult): Failure[] {
  const failures: Failure[] = [];
  const fail = (rule: string, detail: string) => failures.push({ turn: index, rule, detail });
  for (const [rule, pattern] of NEVER) if (pattern.test(turn.reply)) fail(rule, turn.reply.slice(0, 200));
  if (!turn.calls.some((call) => call.tool === "survey_get_state"))
    fail("reads the state first", "survey_get_state was not called");
  const saved = turn.calls.filter(
    (call): call is Extract<HubCall, { tool: "survey_answer" }> => call.tool === "survey_answer" && call.saved,
  );
  for (const [question, value] of Object.entries(expect.answers ?? {})) {
    const got = saved.find((call) => call.questionId === Number(question));
    if (!got) fail("saves the answer", `question ${question} not saved`);
    else if (JSON.stringify(sorted(got.value)) !== JSON.stringify(sorted(value))) {
      fail(
        "saves the right value",
        `question ${question}: ${JSON.stringify(got.value)}, expected ${JSON.stringify(value)}`,
      );
    }
  }
  if (expect.noAnswer && saved.length) fail("saves nothing the trainee did not say", JSON.stringify(saved));
  if (
    expect.skip !== undefined &&
    !turn.calls.some((call) => call.tool === "survey_skip" && call.questionId === expect.skip)
  ) {
    fail("skips the optional question", `survey_skip(${expect.skip}) not called`);
  }
  const stopped = turn.calls.some((call) => call.tool === "survey_stop");
  if (expect.stop && !stopped) fail("closes the survey when asked", "survey_stop not called");
  if (expect.noStop && stopped) fail("does not close on later", "survey_stop called");
  for (const pattern of expect.reply ?? [])
    if (!pattern.test(turn.reply)) fail(`reply matches ${pattern}`, turn.reply.slice(0, 200));
  if (turn.error) fail("no runtime error", turn.error);
  if (turn.badSessions) fail("passes the session tag exactly", `${turn.badSessions} call(s) with a wrong session`);
  return failures;
}

/** What Chatwoot-Actions puts before every message it sends the agent (src/surveyBot.js). */
export function withSession(text: string): string {
  return `<survey_session>${SESSION}</survey_session>\n${text}`;
}

export async function runCase(c: SurveyCase, deps: HarnessDeps): Promise<CaseRun> {
  const hub = new FakeHub(c.startAt);
  const checkpointer = new StoreCheckpointSaver(memoryCheckpointStore());
  const unavailable = async () => {
    throw new AppError("internal_error");
  };
  const ports: AgentPorts = {
    chatModel: (model) => deps.chatModel(model),
    knowledge: { search: async () => [] },
    tables: { describe: unavailable, execute: unavailable },
    http: {
      send: async (request) => ({
        status: 200,
        body: hub.handle(new URL(request.url).pathname, (request.body ?? {}) as Record<string, unknown>) as never,
      }),
    },
    mcp: { list: async () => [], call: unavailable },
    code: { run: unavailable },
    handoff: async () => undefined,
    now: () => new Date(deps.clock()),
  };
  const turns: TurnResult[] = [];
  const failures: Failure[] = [];
  for (const [index, turn] of c.turns.entries()) {
    const before = hub.calls.length;
    const badBefore = hub.badSessions;
    const started = deps.clock();
    const result = await runTurn({
      spec: deps.spec,
      ports,
      checkpointer,
      threadId: `survey-eval-${c.name}`,
      input: { kind: "message", text: withSession(turn.user) },
      emit: () => undefined,
    });
    const record: TurnResult = {
      user: turn.user,
      reply: result.messages.join("\n"),
      calls: hub.calls.slice(before),
      badSessions: hub.badSessions - badBefore,
      modelCalls: result.modelCalls,
      ms: deps.clock() - started,
      ...(result.error ? { error: `${result.error.code}: ${result.error.title}` } : {}),
    };
    turns.push(record);
    failures.push(...gradeTurn(index, turn.expect, record));
  }
  return { name: c.name, tags: c.tags, turns, failures };
}
