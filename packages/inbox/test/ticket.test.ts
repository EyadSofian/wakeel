import { describe, expect, test } from "vitest";
import type { OwnershipDraft } from "../src/cycle";
import { followConversation, ticketSubject, ticketSummary } from "../src/ticket";

const change = (reason: OwnershipDraft["reason"], toOwnerId: string | null): OwnershipDraft => ({
  fromHandler: "unassigned",
  toHandler: toOwnerId ? "member" : "unassigned",
  fromOwnerId: null,
  toOwnerId,
  reason,
});

describe("a ticket follows its conversation (ADR-139 §2)", () => {
  const open = { status: "open", assigneeId: null } as const;
  test.each([
    ["taken", open, "open", change("claim", "a"), { status: "open", assigneeId: "a" }, ["assigned"]],
    [
      "moved",
      { ...open, assigneeId: "a" },
      "open",
      change("takeover", "b"),
      { status: "open", assigneeId: "b" },
      ["assigned"],
    ],
    ["released", { ...open, assigneeId: "a" }, "open", change("release", null), open, ["assigned"]],
    ["replied to by its owner", { ...open, assigneeId: "a" }, "open", null, { status: "open", assigneeId: "a" }, []],
    ["waiting for the customer", open, "pending", null, { status: "waiting", assigneeId: null }, ["waiting"]],
    [
      "answered by the customer",
      { status: "waiting", assigneeId: "a" },
      "open",
      null,
      { status: "open", assigneeId: "a" },
      ["open"],
    ],
    ["snoozed", open, "snoozed", null, open, []],
    [
      "given back to the agent",
      { ...open, assigneeId: "a" },
      "open",
      change("resume_ai", null),
      { status: "open", assigneeId: "a" },
      [],
    ],
    [
      "a new cycle",
      { ...open, assigneeId: "a" },
      "open",
      change("opened", null),
      { status: "open", assigneeId: "a" },
      [],
    ],
    ["resolved", { ...open, assigneeId: "a" }, "resolved", null, { status: "solved", assigneeId: "a" }, ["solved"]],
    [
      "already solved",
      { status: "solved", assigneeId: "a" },
      "open",
      change("claim", "b"),
      { status: "solved", assigneeId: "a" },
      [],
    ],
  ] as const)("%s", (_name, ticket, status, moved, state, kinds) => {
    const next = followConversation(ticket, { status }, moved);
    expect(next.state).toEqual(state);
    expect(next.steps.map((s) => s.kind)).toEqual(kinds);
  });
});

describe("what a ticket the agent opens says", () => {
  test("the reason, then the summary, then the customer's words, on one line", () => {
    expect(ticketSubject(["  يريد\n استرداد المبلغ ", "x"], "f")).toBe("يريد استرداد المبلغ");
    expect(ticketSubject(["", null, "وصل الطلب ناقص"], "f")).toBe("وصل الطلب ناقص");
    expect(ticketSubject([undefined], "")).toBe("—");
  });
  test("cut by characters, never inside one", () => {
    const long = ticketSubject(["ش".repeat(500)], "f");
    expect([...long]).toHaveLength(160);
    expect(long.endsWith("…")).toBe(true);
    expect(ticketSubject(["😀".repeat(400)], "f")).not.toMatch(/[\uD800-\uDBFF]…/);
    expect(ticketSummary("   ")).toBeNull();
  });
});
