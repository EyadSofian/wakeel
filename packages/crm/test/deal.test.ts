import { describe, expect, test } from "vitest";
import {
  canSetLines,
  changeStage,
  type DealState,
  lose,
  missingFor,
  missingToWin,
  needsAttention,
  reopen,
  type StageInfo,
  setNextStep,
  updateDetails,
  validateTitle,
  win,
} from "../src/index";

const NOW = new Date("2026-12-17T10:00:00Z");
const deal = (over: Partial<DealState> = {}): DealState => ({
  status: "open",
  stageId: "s1",
  pipelineId: "p1",
  title: "طلب كورس",
  valueMinor: null,
  currency: null,
  expectedCloseOn: null,
  nextStep: null,
  nextStepDueAt: null,
  noNextStepReason: null,
  lostReasonCode: null,
  lostNote: null,
  closedAt: null,
  customFields: {},
  lineItemCount: 0,
  ...over,
});
const stage = (id: string, name: string, over: Partial<StageInfo> = {}): StageInfo => ({
  id,
  pipelineId: "p1",
  name,
  kind: "open",
  archived: false,
  requirements: [],
  ...over,
});
const S1 = stage("s1", "New");
const S2 = stage("s2", "Qualified");
const WON = stage("sw", "Won", { kind: "won" });
const LOST = stage("sl", "Lost", { kind: "lost" });
const mgr = { override: false, canOverride: false };

describe("needs attention and requirements", () => {
  test("an open deal with neither a next step nor a reason needs attention", () => {
    expect(needsAttention(deal())).toBe(true);
    expect(needsAttention(deal({ nextStep: "Call" }))).toBe(false);
    expect(needsAttention(deal({ noNextStepReason: "Waiting for the customer" }))).toBe(false);
    expect(needsAttention(deal({ status: "won" }))).toBe(false);
  });

  test("each requirement kind", () => {
    const reqs = ["value", "expected_close", "next_step", "field:qualified", "weird"];
    expect(missingFor(deal(), reqs)).toEqual(["value", "expected_close", "next_step", "field:qualified"]);
    const full = deal({
      valueMinor: 100,
      currency: "USD",
      expectedCloseOn: "2026-12-30",
      nextStep: "x",
      customFields: { qualified: "yes" },
    });
    expect(missingFor(full, reqs)).toEqual([]);
    expect(missingFor(deal({ customFields: { qualified: "  " } }), ["field:qualified"])).toEqual(["field:qualified"]);
    expect(missingFor(deal({ customFields: { qualified: false } }), ["field:qualified"])).toEqual([]);
    expect(missingFor(deal({ customFields: { qualified: null } }), ["field:qualified"])).toEqual(["field:qualified"]);
    expect(missingToWin(deal())).toEqual(["value"]);
  });

  test("titles", () => {
    expect(validateTitle("  Deal ")).toBe("Deal");
    expect(validateTitle(" ")).toBeNull();
    expect(validateTitle("x".repeat(201))).toBeNull();
  });
});

describe("changeStage", () => {
  test("moves between open stages and writes the stage names", () => {
    const r = changeStage(deal(), S1, S2, mgr);
    expect(r).toMatchObject({
      ok: true,
      changes: { stageId: "s2" },
      history: { fromStage: "New", toStage: "Qualified", source: "user", reason: null },
    });
  });

  test("an agent's move is recorded as the agent's", () => {
    expect(changeStage(deal(), S1, S2, { ...mgr, source: "agent" })).toMatchObject({ history: { source: "agent" } });
  });

  test.each([
    [deal({ status: "won" }), S2, "deal_not_open"],
    [deal(), stage("sx", "Other", { pipelineId: "p2" }), "deal_stage_other_pipeline"],
    [deal(), WON, "deal_use_won_lost"],
    [deal(), stage("sa", "Old", { archived: true }), "deal_stage_archived"],
    [deal(), S1, "deal_same_stage"],
  ])("%# is refused: %s", (d, target, code) => {
    expect(changeStage(d, S1, target as StageInfo, mgr)).toMatchObject({ ok: false, code });
  });

  test("an unmet requirement blocks and names what is missing", () => {
    const target = stage("s3", "Proposal", { requirements: ["value", "expected_close"] });
    expect(changeStage(deal({ valueMinor: 1, currency: "USD" }), S1, target, mgr)).toEqual({
      ok: false,
      code: "deal_stage_requirements",
      missing: ["expected_close"],
      stage: "Proposal",
    });
  });

  test("a manager may override with a reason; without the right or the reason it is refused", () => {
    const target = stage("s3", "Proposal", { requirements: ["value"] });
    expect(changeStage(deal(), S1, target, { override: true, canOverride: false, reason: "ok" })).toMatchObject({
      code: "deal_override_forbidden",
    });
    expect(changeStage(deal(), S1, target, { override: true, canOverride: true })).toMatchObject({
      code: "deal_override_reason_required",
    });
    expect(changeStage(deal(), S1, target, { override: true, canOverride: true, reason: " " })).toMatchObject({
      code: "deal_override_reason_required",
    });
    expect(changeStage(deal(), S1, target, { override: true, canOverride: true, reason: "Verbal yes" })).toMatchObject({
      ok: true,
      history: { source: "manager_override", reason: "Verbal yes" },
    });
  });
});

describe("win, lose, reopen", () => {
  test("won needs a value unless a manager overrides", () => {
    expect(win(deal(), S1, WON, NOW, mgr)).toMatchObject({
      ok: false,
      code: "deal_won_requirements",
      missing: ["value"],
    });
    const ok = win(deal({ valueMinor: 500, currency: "EGP" }), S1, WON, NOW, mgr);
    expect(ok).toMatchObject({
      ok: true,
      changes: { status: "won", stageId: "sw", closedAt: NOW },
      history: { toStatus: "won", source: "user" },
    });
    expect(win(deal(), S1, WON, NOW, { override: true, canOverride: true, reason: "Contract signed" })).toMatchObject({
      history: { source: "manager_override" },
    });
    expect(win(deal({ status: "lost" }), S1, WON, NOW, mgr)).toMatchObject({ code: "deal_not_open" });
  });

  test("lost needs one of the active reasons", () => {
    const base = { reasonCode: "price", reasonIsActive: true };
    expect(lose(deal(), S1, LOST, NOW, { ...base, note: " too dear " })).toMatchObject({
      ok: true,
      changes: { status: "lost", lostReasonCode: "price", lostNote: "too dear" },
      history: { reason: "price", toStatus: "lost" },
    });
    expect(lose(deal(), S1, LOST, NOW, { ...base, reasonIsActive: false })).toMatchObject({
      code: "deal_lost_reason_invalid",
    });
    expect(lose(deal(), S1, LOST, NOW, { ...base, note: "x".repeat(1001) })).toMatchObject({
      code: "deal_lost_note_too_long",
    });
    expect(lose(deal({ status: "won" }), S1, LOST, NOW, base)).toMatchObject({ code: "deal_not_open" });
  });

  test("reopen returns to the first open stage with a reason and clears the loss", () => {
    const lost = deal({ status: "lost", lostReasonCode: "price", lostNote: "n", closedAt: NOW });
    expect(reopen(lost, LOST, S1, "  They came back ")).toMatchObject({
      ok: true,
      changes: { status: "open", stageId: "s1", closedAt: null, lostReasonCode: null, lostNote: null },
      history: { fromStatus: "lost", toStatus: "open", source: "reopen", reason: "They came back" },
    });
    expect(reopen(lost, LOST, S1, " ")).toMatchObject({ code: "deal_reopen_reason_required" });
    expect(reopen(deal(), S1, S1, "x")).toMatchObject({ code: "deal_already_open" });
  });
});

describe("setNextStep", () => {
  test("a step, or a reason, never neither; one clears the other", () => {
    expect(setNextStep({})).toMatchObject({ code: "deal_next_step_required" });
    expect(setNextStep({ nextStep: " ", noNextStepReason: " " })).toMatchObject({ code: "deal_next_step_required" });
    expect(setNextStep({ nextStep: "x".repeat(301) })).toMatchObject({ code: "deal_next_step_too_long" });
    const due = new Date("2026-12-20T09:00:00Z");
    expect(setNextStep({ nextStep: "Call on Sunday", dueAt: due, noNextStepReason: "ignored" })).toMatchObject({
      ok: true,
      changes: { nextStep: "Call on Sunday", nextStepDueAt: due, noNextStepReason: null },
    });
    expect(setNextStep({ nextStep: null, dueAt: due, noNextStepReason: "Waiting" })).toMatchObject({
      changes: { nextStep: null, nextStepDueAt: null, noNextStepReason: "Waiting" },
    });
  });
});

describe("updateDetails", () => {
  test("an open deal edits title, value and close date, and says what changed", () => {
    const r = updateDetails(deal(), {
      title: " New title ",
      value: { amountMinor: 50_000, currency: "usd" },
      expectedCloseOn: "2026-12-31",
    });
    expect(r).toMatchObject({
      ok: true,
      changed: ["title", "value", "expected_close"],
      changes: { title: "New title", valueMinor: 50_000, currency: "USD", expectedCloseOn: "2026-12-31" },
    });
    expect(updateDetails(deal({ valueMinor: 1, currency: "USD" }), { title: "طلب كورس", value: null })).toMatchObject({
      changes: { valueMinor: null, currency: null },
      changed: ["value"],
    });
  });

  test("validation", () => {
    expect(updateDetails(deal(), { title: " " })).toMatchObject({ code: "deal_title_invalid" });
    expect(updateDetails(deal(), { title: "x", value: { amountMinor: -1, currency: "USD" } })).toMatchObject({
      code: "deal_value_negative",
    });
    expect(updateDetails(deal(), { title: "x", value: { amountMinor: 1, currency: "ZZZ" } })).toMatchObject({
      code: "deal_currency_invalid",
    });
    expect(
      updateDetails(deal(), { title: "x", value: { amountMinor: 10_000_000_000_01, currency: "USD" } }),
    ).toMatchObject({ code: "deal_value_too_large" });
  });

  test("lines own the value: a different typed value is refused, the same or none is kept", () => {
    const withLines = deal({ lineItemCount: 2, valueMinor: 9_000, currency: "USD" });
    expect(updateDetails(withLines, { title: "x", value: { amountMinor: 1, currency: "USD" } })).toMatchObject({
      code: "deal_value_from_lines",
    });
    expect(updateDetails(withLines, { title: "x", value: { amountMinor: 9_000, currency: "USD" } })).toMatchObject({
      ok: true,
      changes: { valueMinor: 9_000 },
    });
    expect(updateDetails(withLines, { title: "x" })).toMatchObject({
      ok: true,
      changes: { valueMinor: 9_000, currency: "USD" },
    });
  });

  test("a closed deal keeps its value and close date; its title can still be corrected", () => {
    const won = deal({ status: "won", valueMinor: 9_000, currency: "USD", expectedCloseOn: "2026-12-01" });
    expect(updateDetails(won, { title: "Fixed title" })).toMatchObject({
      ok: true,
      changed: ["title"],
      changes: { valueMinor: 9_000, expectedCloseOn: "2026-12-01" },
    });
    expect(updateDetails(won, { title: "x", value: { amountMinor: 1, currency: "USD" } })).toMatchObject({
      code: "deal_closed",
    });
    expect(updateDetails(won, { title: "x", expectedCloseOn: "2027-01-01" })).toMatchObject({ code: "deal_closed" });
    expect(updateDetails(won, { title: "x", expectedCloseOn: null })).toMatchObject({ ok: true });
  });

  test("lines can only change on an open deal", () => {
    expect(canSetLines({ status: "open" })).toBeNull();
    expect(canSetLines({ status: "won" })).toBe("deal_closed");
  });
});
