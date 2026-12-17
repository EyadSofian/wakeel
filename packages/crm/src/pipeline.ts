import { MAX_OPEN_STAGES, type StageInput } from "@wakeel/contracts";

/**
 * Pipeline rules (ADR-115 §2), ported from Avenor's Pipeline aggregate. A pipeline has up to 20
 * open stages, then exactly one Won and one Lost. Stages are archived, never deleted: a removed
 * stage with open deals must name where they go, and each such move is written to the deal's
 * history. Pure: the store applies the plan this returns.
 */

export type PipelineIssue =
  | "pipeline_name_invalid"
  | "pipeline_stages_invalid"
  | "pipeline_stage_name_invalid"
  | "pipeline_probability_invalid"
  | "pipeline_requirement_unknown"
  | "pipeline_stage_duplicate"
  | "pipeline_stage_repeated"
  | "pipeline_stage_unknown"
  | "pipeline_retire_repeated"
  | "pipeline_retire_not_removed"
  | "pipeline_retire_target_invalid"
  | "pipeline_stage_has_deals"
  | "pipeline_archived"
  | "pipeline_default_cannot_archive"
  | "pipeline_has_open_deals";

export const REQUIREMENT_PATTERN = /^(value|expected_close|next_step|field:[a-z][a-z0-9_]{0,39})$/;

export function validatePipelineName(name: string): PipelineIssue | null {
  const t = name.trim();
  return t.length === 0 || t.length > 100 ? "pipeline_name_invalid" : null;
}

export function validateStages(
  stages: readonly Pick<StageInput, "name" | "probability" | "requirements">[],
): PipelineIssue | null {
  if (stages.length === 0 || stages.length > MAX_OPEN_STAGES) return "pipeline_stages_invalid";
  for (const s of stages) {
    const name = s.name.trim();
    if (name.length === 0 || name.length > 60) return "pipeline_stage_name_invalid";
    if (s.probability !== undefined && (s.probability < 0 || s.probability > 100))
      return "pipeline_probability_invalid";
    if ((s.requirements ?? []).some((r) => !REQUIREMENT_PATTERN.test(r))) return "pipeline_requirement_unknown";
  }
  const names = stages.map((s) => s.name.trim().toLowerCase());
  // Won and Lost are the terminal stages' names.
  if (new Set(names).size !== names.length || names.some((n) => n === "won" || n === "lost"))
    return "pipeline_stage_duplicate";
  return null;
}

export interface ActiveStage {
  id: string;
  name: string;
}

export interface EditPlan {
  /** Stages to update, in their new open order (position follows the index). */
  update: { id: string; input: StageInput; position: number }[];
  /** Stages to add. */
  add: { input: StageInput; position: number }[];
  /** Removed stages to archive. */
  archive: string[];
  /** Open deals to move out of a removed stage. */
  remap: { fromStageId: string; toStageId: string }[];
  /** Positions of Won, Lost and then the archived stages follow the open ones. */
  openCount: number;
}

/**
 * What an edit does, or why it cannot. `stagesWithOpenDeals` are the active stages that hold open
 * deals; `retire` says where each removed one's deals go.
 */
export function planEdit(input: {
  archived: boolean;
  name: string;
  active: readonly ActiveStage[];
  edits: readonly StageInput[];
  retire: readonly { stageId: string; moveOpenDealsTo: string }[];
  stagesWithOpenDeals: ReadonlySet<string>;
}): { ok: true; plan: EditPlan } | { ok: false; code: PipelineIssue; stages?: string[] } {
  if (input.archived) return { ok: false, code: "pipeline_archived" };
  const nameIssue = validatePipelineName(input.name);
  if (nameIssue) return { ok: false, code: nameIssue };
  const stageIssue = validateStages(input.edits);
  if (stageIssue) return { ok: false, code: stageIssue };

  const active = new Map(input.active.map((s) => [s.id, s]));
  const kept = input.edits.flatMap((e) => (e.id ? [e.id] : []));
  if (new Set(kept).size !== kept.length) return { ok: false, code: "pipeline_stage_repeated" };
  if (kept.some((id) => !active.has(id))) return { ok: false, code: "pipeline_stage_unknown" };
  const removed = new Set([...active.keys()].filter((id) => !kept.includes(id)));

  if (new Set(input.retire.map((r) => r.stageId)).size !== input.retire.length)
    return { ok: false, code: "pipeline_retire_repeated" };
  if (input.retire.some((r) => !removed.has(r.stageId))) return { ok: false, code: "pipeline_retire_not_removed" };
  if (input.retire.some((r) => !kept.includes(r.moveOpenDealsTo)))
    return { ok: false, code: "pipeline_retire_target_invalid" };
  const unplaced = [...removed]
    .filter((id) => input.stagesWithOpenDeals.has(id) && !input.retire.some((r) => r.stageId === id))
    .map((id) => active.get(id)?.name ?? id);
  if (unplaced.length > 0) return { ok: false, code: "pipeline_stage_has_deals", stages: unplaced };

  return {
    ok: true,
    plan: {
      update: input.edits.flatMap((e, position) => (e.id ? [{ id: e.id, input: e, position }] : [])),
      add: input.edits.flatMap((e, position) => (e.id ? [] : [{ input: e, position }])),
      archive: [...removed],
      remap: input.retire.map((r) => ({ fromStageId: r.stageId, toStageId: r.moveOpenDealsTo })),
      openCount: input.edits.length,
    },
  };
}

/** Whether a pipeline can be archived now: not the default, and no open deals. */
export function archiveIssue(input: {
  archived: boolean;
  isDefault: boolean;
  openDeals: number;
}): PipelineIssue | null {
  if (input.archived) return null;
  if (input.isDefault) return "pipeline_default_cannot_archive";
  if (input.openDeals > 0) return "pipeline_has_open_deals";
  return null;
}

/** The pipeline a workspace starts with (Avenor's "Sales"), and the lost reasons that go with it. */
export const DEFAULT_PIPELINE = {
  name: "Sales",
  stages: [
    { name: "New", nameAr: "جديد", probability: 10, requirements: [] as string[] },
    { name: "Contacted", nameAr: "تم التواصل", probability: 20, requirements: [] as string[] },
    { name: "Qualified", nameAr: "مؤهل", probability: 40, requirements: [] as string[] },
    { name: "Proposal", nameAr: "عرض مقدم", probability: 60, requirements: ["value"] },
    { name: "Negotiation", nameAr: "تفاوض", probability: 80, requirements: ["value", "expected_close"] },
  ],
  won: { name: "Won", nameAr: "تم الفوز" },
  lost: { name: "Lost", nameAr: "خسارة" },
} as const;

export const DEFAULT_LOST_REASONS = [
  { code: "no_response", label: "No response", labelAr: "لا يوجد رد" },
  { code: "price", label: "Price", labelAr: "السعر" },
  { code: "competitor", label: "Chose a competitor", labelAr: "اختار منافساً" },
  { code: "not_qualified", label: "Not qualified", labelAr: "غير مؤهل" },
  { code: "timing", label: "Timing / not now", labelAr: "التوقيت غير مناسب" },
  { code: "not_suitable", label: "Offer not suitable", labelAr: "العرض غير مناسب" },
  { code: "other", label: "Other", labelAr: "أخرى" },
] as const;
