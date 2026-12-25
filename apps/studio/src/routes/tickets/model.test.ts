import type { TicketEvent } from "@wakeel/contracts/browser";
import { interpolate } from "@wakeel/web/i18n";
import { expect, test } from "vitest";
import { type TicketsKey, ticketsEn } from "../../i18n/messages/tickets";
import { eventLine, shortDate } from "./model";

const t = (key: TicketsKey, params?: Record<string, string | number>) => interpolate(ticketsEn[key], params);
const names: Record<string, string> = { mem_a: "Sara", mem_b: "Omar" };
const line = (over: Partial<TicketEvent>) =>
  eventLine(
    {
      id: "tkv_1",
      kind: "opened",
      actorMembershipId: null,
      toMembershipId: null,
      detail: null,
      at: "",
      ...over,
    } as never,
    t,
    (id) => names[id],
  );
const [a, b, gone] = ["mem_a", "mem_b", "mem_gone"] as never[];

test.each([
  [{ kind: "opened" }, "Opened by the agent"],
  [{ kind: "opened", actorMembershipId: a }, "Opened by Sara"],
  [{ kind: "assigned", actorMembershipId: a, toMembershipId: a }, "Sara took it"],
  [{ kind: "assigned", actorMembershipId: a, toMembershipId: b }, "Sara gave it to Omar"],
  [{ kind: "assigned", actorMembershipId: a }, "Sara let it go"],
  [{ kind: "assigned", actorMembershipId: gone, toMembershipId: b }, "A former member gave it to Omar"],
  [{ kind: "open" }, "The customer replied"],
  [{ kind: "open", actorMembershipId: a }, "Sara marked it open"],
  [{ kind: "priority", actorMembershipId: a, detail: "urgent" }, "Sara set the priority to Urgent"],
  [{ kind: "solved" }, "Solved when the conversation ended"],
  [{ kind: "solved", actorMembershipId: b }, "Omar solved it"],
  [{ kind: "handed_over", detail: "x" }, "The agent asked for a person again"],
] as [Partial<TicketEvent>, string][])("%o reads as a sentence", (event, text) => {
  expect(line(event)).toBe(text);
});

test("a row's date shows the time this year, and the year before that", () => {
  const show = shortDate("en", new Date(2026, 11, 10));
  expect(show(new Date(2026, 1, 3, 9, 5))).toMatch(/^Feb 3, 9:05\sAM$/);
  expect(show(new Date(2025, 11, 31, 9, 5))).toBe("Dec 31, 2025");
});
