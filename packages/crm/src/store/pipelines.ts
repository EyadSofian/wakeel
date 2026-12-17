import {
  AppError,
  type CreatePipelineRequest,
  newId,
  type Pipeline,
  type UpdatePipelineRequest,
} from "@wakeel/contracts";
import { dealStageChanges, deals, pipelineStages, pipelines, type Tx } from "@wakeel/db";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { archiveIssue, planEdit, validatePipelineName, validateStages } from "../pipeline";
import { ensureDefaults } from "./defaults";
import { workspaceNow } from "./ids";
import { checkRevision, raise } from "./issues";

/** Pipelines and their stages (ADR-115 §2). Stages are archived, never deleted. */

type StageRow = typeof pipelineStages.$inferSelect;

const toStage = (s: StageRow) => ({
  id: s.id as Pipeline["stages"][number]["id"],
  name: s.name,
  nameAr: s.nameAr,
  kind: s.kind as "open" | "won" | "lost",
  position: s.position,
  probability: s.probability,
  requirements: s.requirements,
  archived: s.archived,
});

const toPipeline = (p: typeof pipelines.$inferSelect, stages: StageRow[]): Pipeline => ({
  id: p.id as Pipeline["id"],
  name: p.name,
  isDefault: p.isDefault,
  archived: p.archived,
  revision: p.revision,
  stages: stages.sort((a, b) => a.position - b.position).map(toStage),
});

export async function listPipelines(tx: Tx, options: { includeArchived?: boolean } = {}): Promise<Pipeline[]> {
  await ensureDefaults(tx);
  const rows = await tx.select().from(pipelines).orderBy(asc(pipelines.createdAt), asc(pipelines.id));
  const stages = await tx.select().from(pipelineStages);
  return rows
    .filter((p) => options.includeArchived || !p.archived)
    .map((p) =>
      toPipeline(
        p,
        stages.filter((s) => s.pipelineId === p.id),
      ),
    );
}

export async function getPipeline(tx: Tx, id: string): Promise<Pipeline> {
  const [p] = await tx.select().from(pipelines).where(eq(pipelines.id, id));
  if (!p) throw new AppError("not_found");
  const stages = await tx.select().from(pipelineStages).where(eq(pipelineStages.pipelineId, id));
  return toPipeline(p, stages);
}

export async function createPipeline(tx: Tx, input: CreatePipelineRequest): Promise<Pipeline> {
  await ensureDefaults(tx);
  const nameIssue = validatePipelineName(input.name);
  if (nameIssue) raise({ code: nameIssue });
  const stageIssue = validateStages(input.stages);
  if (stageIssue) raise({ code: stageIssue });
  const id = newId("pip");
  await tx.insert(pipelines).values({ id, workspaceId: workspaceNow, name: input.name.trim() });
  const open = input.stages;
  await tx.insert(pipelineStages).values([
    ...open.map((s, i) => ({
      id: newId("stg"),
      workspaceId: workspaceNow,
      pipelineId: id,
      name: s.name.trim(),
      nameAr: s.nameAr?.trim() || null,
      kind: "open",
      position: i,
      probability: s.probability ?? null,
      requirements: [...new Set(s.requirements)],
    })),
    {
      id: newId("stg"),
      workspaceId: workspaceNow,
      pipelineId: id,
      name: "Won",
      nameAr: "تم الفوز",
      kind: "won",
      position: open.length,
      probability: 100,
      requirements: [],
    },
    {
      id: newId("stg"),
      workspaceId: workspaceNow,
      pipelineId: id,
      name: "Lost",
      nameAr: "خسارة",
      kind: "lost",
      position: open.length + 1,
      probability: 0,
      requirements: [],
    },
  ]);
  return getPipeline(tx, id);
}

/**
 * Replaces the open stages (an edit with an id updates that stage, one without adds one, an active
 * stage left out is archived) and moves the open deals of each removed stage where the editor said,
 * writing each move to the deal's history as `pipeline_edit` (Avenor's CRM-04).
 */
export async function updatePipeline(
  tx: Tx,
  id: string,
  input: UpdatePipelineRequest,
  expectedRevision: number,
  actorMembershipId: string,
): Promise<Pipeline> {
  const [row] = await tx.select().from(pipelines).where(eq(pipelines.id, id)).for("update");
  if (!row) throw new AppError("not_found");
  const current = await getPipeline(tx, id);
  checkRevision(row.revision, expectedRevision, current);
  const active = current.stages.filter((s) => s.kind === "open" && !s.archived);
  const withDeals = await tx
    .selectDistinct({ stageId: deals.stageId })
    .from(deals)
    .where(and(eq(deals.pipelineId, id), eq(deals.status, "open")));
  const planned = planEdit({
    archived: row.archived,
    name: input.name,
    active: active.map((s) => ({ id: s.id, name: s.name })),
    edits: input.stages,
    retire: input.retire,
    stagesWithOpenDeals: new Set(withDeals.map((d) => d.stageId)),
  });
  if (!planned.ok) raise(planned);
  const plan = planned.plan;
  const names = new Map(current.stages.map((s) => [s.id as string, s.name]));

  for (const u of plan.update) {
    await tx
      .update(pipelineStages)
      .set({
        name: u.input.name.trim(),
        nameAr: u.input.nameAr?.trim() || null,
        probability: u.input.probability ?? null,
        requirements: [...new Set(u.input.requirements)],
        position: u.position,
      })
      .where(eq(pipelineStages.id, u.id));
    names.set(u.id, u.input.name.trim());
  }
  for (const a of plan.add) {
    await tx.insert(pipelineStages).values({
      id: newId("stg"),
      workspaceId: workspaceNow,
      pipelineId: id,
      name: a.input.name.trim(),
      nameAr: a.input.nameAr?.trim() || null,
      kind: "open",
      position: a.position,
      probability: a.input.probability ?? null,
      requirements: [...new Set(a.input.requirements)],
    });
  }
  // Positions are unique per pipeline in spirit: open, then Won, Lost, then archived.
  let position = plan.openCount;
  const terminals = current.stages.filter((s) => s.kind !== "open");
  for (const t of terminals.sort((a, b) => (a.kind === "won" ? -1 : 1) - (b.kind === "won" ? -1 : 1))) {
    await tx.update(pipelineStages).set({ position: position++ }).where(eq(pipelineStages.id, t.id));
  }
  const earlier = current.stages.filter((s) => s.kind === "open" && s.archived);
  for (const id of [...plan.archive, ...earlier.map((s) => s.id)]) {
    await tx.update(pipelineStages).set({ archived: true, position: position++ }).where(eq(pipelineStages.id, id));
  }
  for (const r of plan.remap) {
    const moved = await tx
      .update(deals)
      .set({ stageId: r.toStageId, revision: sql`${deals.revision} + 1`, updatedAt: sql`now()` })
      .where(and(eq(deals.stageId, r.fromStageId), eq(deals.status, "open")))
      .returning({ id: deals.id });
    const from = names.get(r.fromStageId) ?? "";
    const to = names.get(r.toStageId) ?? "";
    if (moved.length > 0) {
      await tx.insert(dealStageChanges).values(
        moved.map((m) => ({
          id: newId("dsc"),
          workspaceId: workspaceNow,
          dealId: m.id,
          fromStageName: from,
          toStageName: to,
          fromStatus: "open",
          toStatus: "open",
          actorMemberId: actorMembershipId,
          source: "pipeline_edit",
          reason: `Stage '${from}' was removed from the pipeline`,
        })),
      );
    }
  }
  await tx
    .update(pipelines)
    .set({ name: input.name.trim(), revision: sql`${pipelines.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(pipelines.id, id));
  return getPipeline(tx, id);
}

export async function setDefaultPipeline(tx: Tx, id: string): Promise<Pipeline> {
  const [row] = await tx.select().from(pipelines).where(eq(pipelines.id, id)).for("update");
  if (!row) throw new AppError("not_found");
  if (row.archived) raise({ code: "pipeline_archived" });
  await tx
    .update(pipelines)
    .set({ isDefault: false })
    .where(and(eq(pipelines.isDefault, true), sql`${pipelines.id} <> ${id}`));
  await tx
    .update(pipelines)
    .set({ isDefault: true, revision: sql`${pipelines.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(pipelines.id, id));
  return getPipeline(tx, id);
}

export async function archivePipeline(tx: Tx, id: string, expectedRevision: number): Promise<void> {
  const [row] = await tx.select().from(pipelines).where(eq(pipelines.id, id)).for("update");
  if (!row) throw new AppError("not_found");
  checkRevision(row.revision, expectedRevision, await getPipeline(tx, id));
  const [open] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(deals)
    .where(and(eq(deals.pipelineId, id), eq(deals.status, "open")));
  const issue = archiveIssue({ archived: row.archived, isDefault: row.isDefault, openDeals: open?.n ?? 0 });
  if (issue) throw new AppError(issue, issue === "pipeline_has_open_deals" ? { openDeals: open?.n ?? 0 } : {});
  await tx
    .update(pipelines)
    .set({ archived: true, revision: sql`${pipelines.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(pipelines.id, id));
}

export async function pipelineUsage(
  tx: Tx,
  id: string,
): Promise<{ pipelineId: string; openDealsByStage: Record<string, number> }> {
  const [row] = await tx.select({ id: pipelines.id }).from(pipelines).where(eq(pipelines.id, id));
  if (!row) throw new AppError("not_found");
  const counts = await tx
    .select({ stageId: deals.stageId, n: sql<number>`count(*)::int` })
    .from(deals)
    .where(and(eq(deals.pipelineId, id), eq(deals.status, "open")))
    .groupBy(deals.stageId);
  return { pipelineId: id, openDealsByStage: Object.fromEntries(counts.map((c) => [c.stageId, c.n])) };
}

export async function stagesOf(tx: Tx, ids: string[]): Promise<StageRow[]> {
  return ids.length ? tx.select().from(pipelineStages).where(inArray(pipelineStages.id, ids)) : [];
}
