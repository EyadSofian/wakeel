import type { AgentRunEvent } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { fmtMs, graphNodeOf, liveStatus, timeline } from "./run-timeline";

const at = (ms: number) => new Date(Date.parse("2026-12-10T10:00:00.000Z") + ms).toISOString();
const tokens = { input: 900, cachedInput: 700, output: 40, reasoning: 0 };

const events: AgentRunEvent[] = [
  {
    type: "run_started",
    at: at(0),
    turnId: "turn_01m9es2j2qzp9vvvrfg07epnzx",
    conversationId: "conv_01m9es2j2qzp9vvvrfg07epnzx",
    botId: "bot_01m9es2j2qzp9vvvrfg07epnzx",
  },
  { type: "retrieval", at: at(400), agent: "main", knowledge: "courses", query: "Revit", hits: 3, ms: 350 },
  { type: "step_started", at: at(400), stepId: "main:1", agent: "main", model: "gpt-6.1-terra" },
  { type: "token", stepId: "main:1", agent: "main", text: "x" },
  {
    type: "step_finished",
    at: at(2400),
    stepId: "main:1",
    agent: "main",
    model: "gpt-6.1-terra",
    ms: 2000,
    tokens,
    toolCalls: 1,
  },
  { type: "tool_started", at: at(2450), callId: "c1", agent: "main", tool: "course_prices", input: '{"code":"861"}' },
  {
    type: "tool_finished",
    at: at(2500),
    callId: "c1",
    agent: "main",
    tool: "course_prices",
    ms: 50,
    ok: false,
    output: "{}",
    error: { code: "tool_failed", title: "No such column", fix: "" },
  },
  {
    type: "tool_finished",
    at: at(2600),
    callId: "late",
    agent: "advisor",
    tool: "search_courses",
    ms: 100,
    ok: true,
    output: "3 passages",
  },
  { type: "message", at: at(3000), text: "كورس Revit 40 ساعة" },
  { type: "run_finished", at: at(3100), ms: 3100, status: "completed", tokens },
];

describe("timeline", () => {
  test("places every step, tool, search and reply on the run's time axis", () => {
    const { rows, summary } = timeline(events);
    expect(rows.map((r) => [r.kind, r.label, r.startMs, r.ms, r.status])).toEqual([
      ["retrieval", "Searched courses", 50, 350, "ok"],
      ["step", "Thinking", 400, 2000, "ok"],
      ["tool", "course_prices", 2450, 50, "error"],
      ["tool", "search_courses", 2500, 100, "ok"],
      ["message", "Replied", 3000, 0, "ok"],
    ]);
    expect(rows[1]?.detail).toBe("gpt-6.1-terra · 1600 in (700 cached) · 40 out · 1 tool call");
    expect(rows[2]?.error?.title).toBe("No such column");
    expect(summary).toMatchObject({ status: "completed", ms: 3100, modelCalls: 1, toolCalls: 2 });
  });

  test("shows a live run as running until it finishes", () => {
    const live = timeline(events.slice(0, 3));
    expect(live.summary.status).toBe("running");
    expect(live.rows.find((r) => r.kind === "step")?.status).toBe("running");
    const failed = timeline([
      ...events.slice(0, 3),
      {
        type: "run_finished",
        at: at(5000),
        ms: 5000,
        status: "failed",
        tokens,
        error: { code: "turn_failed", title: "x", fix: "y" },
      },
    ]);
    expect(failed.rows.find((r) => r.kind === "step")?.status).toBe("error");
  });

  test("formats durations and maps events to graph nodes", () => {
    expect([fmtMs(undefined), fmtMs(420), fmtMs(2400), fmtMs(42_000)]).toEqual(["…", "420 ms", "2.4 s", "42 s"]);
    const owner = (tool: string) => (tool === "course_prices" ? "tool:course_prices" : undefined);
    expect(graphNodeOf(events[2] as AgentRunEvent, owner)).toBe("agent");
    expect(
      graphNodeOf({ ...(events[4] as Extract<AgentRunEvent, { type: "step_finished" }>), agent: "advisor" }, owner),
    ).toBe("subagent:advisor");
    expect(graphNodeOf(events[5] as AgentRunEvent, owner)).toBe("tool:course_prices");
    expect(graphNodeOf(events[1] as AgentRunEvent, owner)).toBe("knowledge:courses");
    expect(graphNodeOf(events[8] as AgentRunEvent, owner)).toBeUndefined();
  });
});

test("liveStatus says what the agent does now, from the events so far", () => {
  expect(liveStatus(events.slice(0, 1))).toBe("Starting");
  expect(liveStatus(events.slice(0, 2))).toBe("Searched courses");
  expect(liveStatus(events.slice(0, 3))).toBe("Thinking");
  expect(liveStatus(events.slice(0, 4))).toBe("Writing");
  expect(liveStatus(events.slice(0, 6))).toBe("Using course_prices");
  expect(liveStatus(events.slice(0, 7))).toBe("Thinking");
  expect(
    liveStatus([{ type: "step_started", at: at(0), stepId: "advisor:1", agent: "advisor", model: "gpt-6.1-terra" }]),
  ).toBe("advisor: Thinking");
});
