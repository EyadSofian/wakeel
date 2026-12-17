import { describe, expect, test } from "vitest";
import {
  assign,
  type CycleState,
  claim,
  handoff,
  onInbound,
  onMemberReply,
  openCycle,
  resolve,
  responseClocks,
  resumeAi,
  setPending,
  snooze,
  wake,
} from "../src/index";

const NOW = new Date("2026-12-17T10:00:00Z");
const state = (over: Partial<CycleState> = {}): CycleState => ({
  status: "open",
  handler: "unassigned",
  ownerId: null,
  aiPaused: false,
  snoozedUntil: null,
  snoozeUntilReply: false,
  ...over,
});
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => {
  expect(r.ok).toBe(true);
  return r as Extract<T, { ok: true }>;
};

describe("openCycle", () => {
  test("an agent on the channel answers first", () => {
    const r = must(openCycle({ hasAgent: true }));
    expect(r.cycle).toMatchObject({ handler: "ai", ownerId: null, aiPaused: false });
    expect(r.change?.reason).toBe("opened");
  });

  test("a returning customer goes back to the previous owner", () => {
    const r = must(openCycle({ hasAgent: false, stickyOwnerId: "mem_a" }));
    expect(r.cycle).toMatchObject({ handler: "member", ownerId: "mem_a" });
    expect(r.change?.reason).toBe("routing");
  });

  test("an agent wins over a sticky owner, and nobody means unassigned", () => {
    expect(must(openCycle({ hasAgent: true, stickyOwnerId: "mem_a" })).cycle.handler).toBe("ai");
    const none = must(openCycle({ hasAgent: false }));
    expect(none.cycle.handler).toBe("unassigned");
    expect(none.change).toBeNull();
  });
});

describe("onInbound", () => {
  test("wakes a snoozed or pending cycle and leaves an open one alone", () => {
    expect(onInbound(state({ status: "snoozed", snoozedUntil: NOW, snoozeUntilReply: true }))).toMatchObject({
      status: "open",
      snoozedUntil: null,
      snoozeUntilReply: false,
    });
    expect(onInbound(state({ status: "pending" })).status).toBe("open");
    const open = state({ handler: "member", ownerId: "mem_a" });
    expect(onInbound(open)).toBe(open);
  });
});

describe("onMemberReply", () => {
  test("a reply on an unassigned cycle claims it and stops automation", () => {
    const r = must(onMemberReply(state(), "mem_a"));
    expect(r.cycle).toMatchObject({ handler: "member", ownerId: "mem_a", aiPaused: true });
    expect(r.change?.reason).toBe("reply");
  });

  test("a reply on a cycle the agent holds takes it over", () => {
    expect(must(onMemberReply(state({ handler: "ai" }), "mem_a")).cycle).toMatchObject({
      handler: "member",
      ownerId: "mem_a",
    });
  });

  test("a reply on someone else's cycle does not move ownership", () => {
    const r = must(onMemberReply(state({ handler: "member", ownerId: "mem_b" }), "mem_a"));
    expect(r.cycle.ownerId).toBe("mem_b");
    expect(r.change).toBeNull();
  });

  test("a reply wakes a snoozed cycle; a resolved one refuses", () => {
    expect(must(onMemberReply(state({ status: "snoozed", snoozedUntil: NOW }), "mem_a")).cycle.status).toBe("open");
    expect(onMemberReply(state({ status: "resolved" }), "mem_a")).toEqual({ ok: false, code: "cycle_resolved" });
  });
});

describe("claim and assign", () => {
  test("claim takes an unassigned or agent-held cycle", () => {
    expect(must(claim(state(), "mem_a")).change?.reason).toBe("claim");
    expect(must(claim(state({ handler: "ai" }), "mem_a")).cycle.aiPaused).toBe(true);
  });

  test("claim refuses someone else's cycle, and is idempotent for the owner", () => {
    expect(claim(state({ handler: "member", ownerId: "mem_b" }), "mem_a")).toEqual({
      ok: false,
      code: "already_owned",
    });
    expect(must(claim(state({ handler: "member", ownerId: "mem_a" }), "mem_a")).change).toBeNull();
  });

  test("assign distinguishes a takeover, an assignment and a release", () => {
    expect(must(assign(state(), "mem_a")).change?.reason).toBe("assign");
    expect(must(assign(state({ handler: "member", ownerId: "mem_b" }), "mem_a")).change?.reason).toBe("takeover");
    const released = must(assign(state({ handler: "member", ownerId: "mem_b" }), null));
    expect(released.change?.reason).toBe("release");
    expect(released.cycle).toMatchObject({ handler: "unassigned", ownerId: null, aiPaused: true });
  });

  test("a resolved cycle refuses claim, assign, handoff and pending", () => {
    const done = state({ status: "resolved" });
    for (const r of [claim(done, "m"), assign(done, "m"), handoff(done), setPending(done), resumeAi(done, true)]) {
      expect(r).toEqual({ ok: false, code: "cycle_resolved" });
    }
  });
});

describe("handoff and Resume AI", () => {
  test("a handoff sends the cycle to people and keeps the agent silent", () => {
    const r = must(handoff(state({ handler: "ai", status: "snoozed", snoozedUntil: NOW })));
    expect(r.cycle).toMatchObject({ status: "open", handler: "unassigned", aiPaused: true, snoozedUntil: null });
    expect(r.change?.reason).toBe("handoff");
  });

  test("Resume AI is explicit, needs an agent, and needs the agent to be paused", () => {
    const paused = state({ handler: "member", ownerId: "mem_a", aiPaused: true });
    const r = must(resumeAi(paused, true));
    expect(r.cycle).toMatchObject({ handler: "ai", ownerId: null, aiPaused: false });
    expect(r.change?.reason).toBe("resume_ai");
    expect(resumeAi(paused, false)).toEqual({ ok: false, code: "no_agent" });
    expect(resumeAi(state({ handler: "ai" }), true)).toEqual({ ok: false, code: "ai_not_paused" });
  });
});

describe("pending, snooze, wake", () => {
  test("pending pauses the clocks", () => {
    expect(must(setPending(state())).cycle.status).toBe("pending");
  });

  test("snooze needs a time in the future or 'until reply'", () => {
    expect(snooze(state(), { untilReply: false }, NOW)).toEqual({ ok: false, code: "snooze_needs_time" });
    expect(snooze(state(), { until: NOW, untilReply: false }, NOW)).toEqual({ ok: false, code: "snooze_in_past" });
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(must(snooze(state(), { until: later, untilReply: false }, NOW)).cycle).toMatchObject({
      status: "snoozed",
      snoozedUntil: later,
    });
    expect(must(snooze(state(), { untilReply: true }, NOW)).cycle.snoozeUntilReply).toBe(true);
    expect(snooze(state({ status: "resolved" }), { untilReply: true }, NOW)).toEqual({
      ok: false,
      code: "cycle_resolved",
    });
  });

  test("wake only applies to a snoozed cycle", () => {
    expect(must(wake(state({ status: "snoozed", snoozedUntil: NOW }))).cycle.status).toBe("open");
    expect(wake(state())).toEqual({ ok: false, code: "not_snoozed" });
  });
});

describe("resolve", () => {
  test("resolves, and can require a summary", () => {
    expect(must(resolve(state(), { category: "won", summaryRequired: false })).cycle.status).toBe("resolved");
    expect(resolve(state(), { category: "won", summaryRequired: true })).toEqual({
      ok: false,
      code: "summary_required",
    });
    expect(resolve(state(), { category: "won", summary: "  ", summaryRequired: true })).toEqual({
      ok: false,
      code: "summary_required",
    });
    expect(must(resolve(state(), { category: "won", summary: "Sold", summaryRequired: true })).cycle.status).toBe(
      "resolved",
    );
  });

  test("an already resolved cycle refuses", () => {
    expect(resolve(state({ status: "resolved" }), { category: "other", summaryRequired: false })).toEqual({
      ok: false,
      code: "cycle_resolved",
    });
  });
});

describe("responseClocks", () => {
  const empty = { firstResponseAt: null, firstHumanReplyAt: null };
  const t1 = new Date("2026-12-17T10:00:00Z");
  const t2 = new Date("2026-12-17T10:05:00Z");

  test("an agent reply is a response but not a human one", () => {
    expect(responseClocks(empty, "agent", t1)).toEqual({ firstResponseAt: t1, firstHumanReplyAt: null });
  });

  test("the first human reply is kept, not overwritten", () => {
    const after = responseClocks(responseClocks(empty, "agent", t1), "member", t2);
    expect(after).toEqual({ firstResponseAt: t1, firstHumanReplyAt: t2 });
    expect(responseClocks(after, "member", new Date("2026-12-17T11:00:00Z"))).toEqual(after);
  });

  test("a system line counts as neither", () => {
    expect(responseClocks(empty, "system", t1)).toEqual(empty);
  });
});
