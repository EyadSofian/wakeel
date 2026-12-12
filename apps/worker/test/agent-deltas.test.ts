import { parseDeltaMessage } from "@wakeel/bridge";
import type { AgentRunEvent } from "@wakeel/contracts";
import { FakeClock } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { createAgentDeltas } from "../src/agent/deltas";

/**
 * ADR-091: an agent turn's tokens reach SSE readers as regular deltas, not one publish per token,
 * and the live run view gets them in batches, in order with everything else.
 */

const TURN = "turn_1";
const token = (text: string, stepId = "main:1", agent = "main"): AgentRunEvent =>
  ({ type: "token", stepId, agent, text }) as AgentRunEvent;
const stepFinished = (): AgentRunEvent =>
  ({ type: "step_finished", at: "2026-12-12T10:00:00.000Z", stepId: "main:1", ms: 10 }) as unknown as AgentRunEvent;

function setup() {
  const clock = new FakeClock(0);
  const deltas: { at: number; key: string; text: string }[] = [];
  const run: { at: number; event: AgentRunEvent }[] = [];
  const errors: unknown[] = [];
  const stream = createAgentDeltas({
    conversationId: "conv_1",
    turnId: TURN,
    clock,
    onError: (err) => errors.push(err),
    publish: async (channel, message) => {
      if (channel === "conversation-deltas:conv_1") {
        const d = parseDeltaMessage(message);
        if (d) deltas.push({ at: clock.now(), key: d.key, text: d.text });
      } else if (channel === "agent-events:conv_1") {
        run.push({ at: clock.now(), event: (JSON.parse(message) as { event: AgentRunEvent }).event });
      }
    },
  });
  return { clock, deltas, run, errors, stream };
}

describe("agent deltas", () => {
  test("a page card goes at once on the step's delta, and every delta after it keeps it (ADR-093)", async () => {
    const { clock, stream } = setup();
    const seen: { at: number; text: string; cards: number }[] = [];
    const card = {
      title: "دبلومة إدارة المرافق",
      imageUrl: "https://academy.example.test/fm.webp",
      actions: [{ type: "url" as const, label: "academy.example.test", value: "https://academy.example.test/fm" }],
    };
    const live = createAgentDeltas({
      conversationId: "conv_2",
      turnId: TURN,
      clock,
      onError: () => {},
      publish: async (channel, message) => {
        const d = channel === "conversation-deltas:conv_2" ? parseDeltaMessage(message) : undefined;
        if (d) seen.push({ at: clock.now(), text: d.text, cards: d.cards?.length ?? 0 });
      },
    });
    live.event(token("أنسب دبلومة ليك"));
    await clock.advance(10);
    live.event({ type: "cards", stepId: "main:1", cards: [card] });
    // Inside the 50 ms window, but a new card is a finished block: it goes now, with the text so far.
    expect(seen).toEqual([
      { at: 0, text: "أنسب دبلومة ليك", cards: 0 },
      { at: 10, text: "أنسب دبلومة ليك", cards: 1 },
    ]);
    await clock.advance(60);
    live.event(token(" هي إدارة المرافق."));
    expect(seen.at(-1)).toEqual({ at: 70, text: "أنسب دبلومة ليك هي إدارة المرافق.", cards: 1 });
    void stream;
  });

  test("the first words go at once, then at most one delta per 50 ms with the whole text so far", async () => {
    const { clock, deltas, stream } = setup();
    stream.event(token("أهلاً"));
    expect(deltas).toEqual([{ at: 0, key: "turn_1:main:1", text: "أهلاً" }]);
    for (const [ms, piece] of [
      [10, " بيك"],
      [20, "! دورة"],
      [30, " PMP"],
    ] as const) {
      await clock.advance(ms - clock.now());
      stream.event(token(piece));
    }
    expect(deltas).toHaveLength(1);
    await clock.advance(50 - clock.now());
    expect(deltas.at(-1)).toEqual({ at: 50, key: "turn_1:main:1", text: "أهلاً بيك! دورة PMP" });
    expect(deltas).toHaveLength(2);
  });

  test("tokens a model writes in a steady stream become steady deltas, not one per token", async () => {
    const { clock, deltas, stream } = setup();
    for (let i = 0; i < 60; i++) {
      await clock.advance(16);
      stream.event(token("ab "));
    }
    stream.close();
    const gaps = deltas.slice(1).map((d, i) => d.at - (deltas[i] as { at: number }).at);
    expect(deltas.length).toBeLessThan(25);
    expect(Math.max(...gaps.slice(0, -1))).toBeLessThanOrEqual(64);
    expect(deltas.at(-1)?.text).toBe("ab ".repeat(60));
  });

  test("the live run view gets tokens merged per step, in order with the other events", async () => {
    const { clock, run, stream } = setup();
    stream.event(token("Hel"));
    stream.event(token("lo"));
    await clock.advance(20);
    stream.event(token(" there"));
    stream.event(stepFinished());
    expect(run.map((r) => r.event.type)).toEqual(["token", "step_finished"]);
    expect(run[0]?.event).toMatchObject({ type: "token", stepId: "main:1", agent: "main", text: "Hello there" });
    await clock.advance(100);
    expect(run).toHaveLength(2);
  });

  test("run tokens go at most every 50 ms, and tokens of different steps are not merged", async () => {
    const { clock, run, stream } = setup();
    stream.event(token("a"));
    stream.event(token("b", "main:1", "researcher"));
    await clock.advance(50);
    expect(run.map((r) => [r.at, (r.event as { text: string }).text])).toEqual([
      [50, "a"],
      [50, "b"],
    ]);
  });

  test("another event sends the pending delta first, so the reader never waits for the timer", async () => {
    const { clock, deltas, stream } = setup();
    stream.event(token("one"));
    await clock.advance(10);
    stream.event(token(" two"));
    stream.event(stepFinished());
    expect(deltas.map((d) => [d.at, d.text])).toEqual([
      [0, "one"],
      [10, "one two"],
    ]);
  });

  test("a new model step starts its own message", async () => {
    const { deltas, stream } = setup();
    stream.event(token("first"));
    stream.event(token("second", "main:2"));
    expect(deltas.map((d) => [d.key, d.text])).toEqual([
      ["turn_1:main:1", "first"],
      ["turn_1:main:2", "second"],
    ]);
  });

  test("sub-agent tokens are not reply text", async () => {
    const { clock, deltas, run, stream } = setup();
    stream.event(token("internal", "researcher:1", "researcher"));
    await clock.advance(50);
    expect(deltas).toEqual([]);
    expect(run).toHaveLength(1);
  });

  test("close sends what is pending, leaves no timer, and later events are dropped", async () => {
    const { clock, deltas, run, stream } = setup();
    stream.event(token("a"));
    stream.event(token("b"));
    stream.close();
    expect(deltas.at(-1)?.text).toBe("ab");
    expect(run.map((r) => (r.event as { text: string }).text)).toEqual(["ab"]);
    expect(clock.pending()).toBe(0);
    stream.event(token("c"));
    stream.event(stepFinished());
    await clock.advance(100);
    expect(deltas.at(-1)?.text).toBe("ab");
    expect(run).toHaveLength(1);
  });

  test("the reply text is cut at the delta's limit", async () => {
    const { deltas, stream } = setup();
    stream.event(token("x".repeat(16_500)));
    expect(deltas.at(-1)?.text).toHaveLength(16_000);
  });

  test("a failed publish is reported, never thrown into the turn", async () => {
    const clock = new FakeClock(0);
    const errors: unknown[] = [];
    const stream = createAgentDeltas({
      conversationId: "conv_1",
      turnId: TURN,
      clock,
      onError: (err) => errors.push(err),
      publish: async () => {
        throw new Error("redis down");
      },
    });
    expect(() => stream.event(token("x"))).not.toThrow();
    expect(() => stream.event(stepFinished())).not.toThrow();
    await clock.advance(0);
    expect(errors.length).toBeGreaterThan(0);
  });
});
