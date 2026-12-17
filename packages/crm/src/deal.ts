import { moneyIssue } from "./money";

/**
 * Deal rules (ADR-115 §2), ported from Avenor's Opportunity aggregate: stage requirements, the
 * next-step rule, a structured lost reason, reopen with a reason, and an append-only history that
 * stores stage names as they were. Pure: functions take a snapshot and return the changed fields
 * and the history line to append, or a refusal code that is also an error-catalogue code.
 */

export type DealStatus = "open" | "won" | "lost";

export interface DealState {
  status: DealStatus;
  stageId: string;
  pipelineId: string;
  title: string;
  valueMinor: number | null;
  currency: string | null;
  expectedCloseOn: string | null;
  nextStep: string | null;
  nextStepDueAt: Date | null;
  noNextStepReason: string | null;
  lostReasonCode: string | null;
  lostNote: string | null;
  closedAt: Date | null;
  customFields: Readonly<Record<string, unknown>>;
  lineItemCount: number;
}

export interface StageInfo {
  id: string;
  pipelineId: string;
  name: string;
  kind: "open" | "won" | "lost";
  archived: boolean;
  requirements: readonly string[];
}

export type DealIssue =
  | "deal_not_open"
  | "deal_stage_other_pipeline"
  | "deal_use_won_lost"
  | "deal_stage_archived"
  | "deal_same_stage"
  | "deal_stage_requirements"
  | "deal_won_requirements"
  | "deal_override_forbidden"
  | "deal_override_reason_required"
  | "deal_lost_reason_invalid"
  | "deal_lost_note_too_long"
  | "deal_already_open"
  | "deal_reopen_reason_required"
  | "deal_next_step_required"
  | "deal_next_step_too_long"
  | "deal_title_invalid"
  | "deal_value_negative"
  | "deal_value_too_large"
  | "deal_currency_invalid"
  | "deal_value_from_lines"
  | "deal_closed";

export interface HistoryDraft {
  fromStage: string | null;
  toStage: string;
  fromStatus: DealStatus;
  toStatus: DealStatus;
  source: "user" | "manager_override" | "reopen" | "pipeline_edit" | "agent" | "created";
  reason: string | null;
}

export type DealResult =
  | { ok: true; changes: Partial<DealState>; history: HistoryDraft | null; changed: string[] }
  | { ok: false; code: DealIssue; missing?: string[]; stage?: string };

const clean = (s: string | null | undefined): string | null => {
  const t = s?.trim();
  return t ? t : null;
};
const refuse = (code: DealIssue, extra: { missing?: string[]; stage?: string } = {}): DealResult => ({
  ok: false,
  code,
  ...extra,
});

/** An open deal with neither a next step nor a recorded reason (Avenor's "needs attention", CRM-01). */
export const needsAttention = (d: Pick<DealState, "status" | "nextStep" | "noNextStepReason">): boolean =>
  d.status === "open" && d.nextStep === null && d.noNextStepReason === null;

export const validateTitle = (title: string): string | null => {
  const t = title.trim();
  return t.length === 0 || t.length > 200 ? null : t;
};

function hasField(fields: Readonly<Record<string, unknown>>, key: string): boolean {
  const v = fields[key];
  if (v === null || v === undefined) return false;
  if (typeof v === "string") return v.trim() !== "";
  return true;
}

/** The requirements of `target` this deal does not meet yet. */
export function missingFor(deal: DealState, requirements: readonly string[]): string[] {
  return requirements.filter((r) => {
    if (r === "value") return deal.valueMinor === null;
    if (r === "expected_close") return deal.expectedCloseOn === null;
    if (r === "next_step") return deal.nextStep === null;
    if (r.startsWith("field:")) return !hasField(deal.customFields, r.slice("field:".length));
    return false;
  });
}

/** Won is a stage entry like any other, so it has requirements: a won deal without a value vanishes from totals. */
export const WON_REQUIREMENTS = ["value"] as const;
export const missingToWin = (deal: DealState): string[] => missingFor(deal, WON_REQUIREMENTS);

function checkOverride(
  missing: string[],
  opts: { override: boolean; canOverride: boolean; reason?: string | undefined },
  blocked: "deal_stage_requirements" | "deal_won_requirements",
  stageName: string,
): DealResult | null {
  if (missing.length === 0) return null;
  if (!opts.override) return refuse(blocked, { missing, stage: stageName });
  if (!opts.canOverride) return refuse("deal_override_forbidden");
  if (!clean(opts.reason)) return refuse("deal_override_reason_required");
  return null;
}

export function changeStage(
  deal: DealState,
  current: StageInfo,
  target: StageInfo,
  opts: { override: boolean; canOverride: boolean; reason?: string | undefined; source?: "user" | "agent" },
): DealResult {
  if (deal.status !== "open") return refuse("deal_not_open");
  if (target.pipelineId !== deal.pipelineId) return refuse("deal_stage_other_pipeline");
  if (target.kind !== "open") return refuse("deal_use_won_lost");
  if (target.archived) return refuse("deal_stage_archived");
  if (target.id === deal.stageId) return refuse("deal_same_stage");
  const missing = missingFor(deal, target.requirements);
  const blocked = checkOverride(missing, opts, "deal_stage_requirements", target.name);
  if (blocked) return blocked;
  return {
    ok: true,
    changes: { stageId: target.id },
    history: {
      fromStage: current.name,
      toStage: target.name,
      fromStatus: "open",
      toStatus: "open",
      source: missing.length > 0 ? "manager_override" : (opts.source ?? "user"),
      reason: missing.length > 0 ? clean(opts.reason) : null,
    },
    changed: ["stage"],
  };
}

export function win(
  deal: DealState,
  current: StageInfo,
  won: StageInfo,
  now: Date,
  opts: { override: boolean; canOverride: boolean; reason?: string | undefined },
): DealResult {
  if (deal.status !== "open") return refuse("deal_not_open");
  const missing = missingToWin(deal);
  const blocked = checkOverride(missing, opts, "deal_won_requirements", won.name);
  if (blocked) return blocked;
  return {
    ok: true,
    changes: { status: "won", stageId: won.id, closedAt: now },
    history: {
      fromStage: current.name,
      toStage: won.name,
      fromStatus: "open",
      toStatus: "won",
      source: missing.length > 0 ? "manager_override" : "user",
      reason: missing.length > 0 ? clean(opts.reason) : null,
    },
    changed: ["status"],
  };
}

/** Closed-lost always carries one of the workspace's active reasons (CRM-04). */
export function lose(
  deal: DealState,
  current: StageInfo,
  lost: StageInfo,
  now: Date,
  input: { reasonCode: string; reasonIsActive: boolean; note?: string | undefined },
): DealResult {
  if (deal.status !== "open") return refuse("deal_not_open");
  if (!input.reasonIsActive) return refuse("deal_lost_reason_invalid");
  if ((input.note?.length ?? 0) > 1000) return refuse("deal_lost_note_too_long");
  return {
    ok: true,
    changes: {
      status: "lost",
      stageId: lost.id,
      closedAt: now,
      lostReasonCode: input.reasonCode,
      lostNote: clean(input.note),
    },
    history: {
      fromStage: current.name,
      toStage: lost.name,
      fromStatus: "open",
      toStatus: "lost",
      source: "user",
      reason: input.reasonCode,
    },
    changed: ["status"],
  };
}

export function reopen(deal: DealState, current: StageInfo, firstOpen: StageInfo, reason: string): DealResult {
  if (deal.status === "open") return refuse("deal_already_open");
  if (!clean(reason)) return refuse("deal_reopen_reason_required");
  return {
    ok: true,
    changes: { status: "open", stageId: firstOpen.id, closedAt: null, lostReasonCode: null, lostNote: null },
    history: {
      fromStage: current.name,
      toStage: firstOpen.name,
      fromStatus: deal.status,
      toStatus: "open",
      source: "reopen",
      reason: reason.trim(),
    },
    changed: ["status"],
  };
}

/** A next step, or an explicit reason why there is none (CRM-01). Either clears the other. */
export function setNextStep(input: {
  nextStep?: string | null | undefined;
  dueAt?: Date | null | undefined;
  noNextStepReason?: string | null | undefined;
}): DealResult {
  const step = clean(input.nextStep);
  const none = clean(input.noNextStepReason);
  if (step === null && none === null) return refuse("deal_next_step_required");
  if ((step?.length ?? 0) > 300 || (none?.length ?? 0) > 300) return refuse("deal_next_step_too_long");
  return {
    ok: true,
    changes: {
      nextStep: step,
      nextStepDueAt: step === null ? null : (input.dueAt ?? null),
      noNextStepReason: step === null ? none : null,
    },
    history: null,
    changed: ["next_step"],
  };
}

/**
 * The title, value and expected close (CRM-01). Lines own the value when there are any: a different
 * typed value is refused, null keeps it. A closed deal keeps its value and close date so won and
 * lost reports never change silently (null means unchanged there); its title can still be corrected.
 */
export function updateDetails(
  deal: DealState,
  input: {
    title: string;
    value?: { amountMinor: number; currency: string } | null | undefined;
    expectedCloseOn?: string | null | undefined;
  },
): DealResult {
  const title = validateTitle(input.title);
  if (title === null) return refuse("deal_title_invalid");
  const value = input.value;
  const same = value ? value.amountMinor === deal.valueMinor && value.currency.toUpperCase() === deal.currency : false;
  if (value && !same) {
    const issue = moneyIssue(value);
    if (issue) return refuse(`deal_${issue}`);
  }
  let amount: number | null;
  let currency: string | null;
  if (deal.lineItemCount > 0) {
    if (value && !same) return refuse("deal_value_from_lines");
    [amount, currency] = [deal.valueMinor, deal.currency];
  } else if (deal.status !== "open" && (value === null || value === undefined)) {
    [amount, currency] = [deal.valueMinor, deal.currency];
  } else {
    [amount, currency] = value ? [value.amountMinor, value.currency.toUpperCase()] : [null, null];
  }
  let expected = input.expectedCloseOn === undefined ? deal.expectedCloseOn : input.expectedCloseOn;
  if (deal.status !== "open" && expected === null) expected = deal.expectedCloseOn;
  if (
    deal.status !== "open" &&
    (amount !== deal.valueMinor || currency !== deal.currency || expected !== deal.expectedCloseOn)
  ) {
    return refuse("deal_closed");
  }
  const changed: string[] = [];
  if (title !== deal.title) changed.push("title");
  if (amount !== deal.valueMinor || currency !== deal.currency) changed.push("value");
  if (expected !== deal.expectedCloseOn) changed.push("expected_close");
  return {
    ok: true,
    changes: { title, valueMinor: amount, currency, expectedCloseOn: expected },
    history: null,
    changed,
  };
}

/** Lines replace the value; a closed deal must be reopened first so won totals do not change silently. */
export function canSetLines(deal: Pick<DealState, "status">): DealIssue | null {
  return deal.status === "open" ? null : "deal_closed";
}
