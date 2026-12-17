import { newId } from "@wakeel/contracts";
import { lostReasons, pipelineStages, pipelines, type Tx } from "@wakeel/db";
import { sql } from "drizzle-orm";
import { DEFAULT_LOST_REASONS, DEFAULT_PIPELINE } from "../pipeline";
import { workspaceNow } from "./ids";

/**
 * A new workspace's first pipeline ("Sales") and lost reasons, made on first use. Several staff may
 * open the first page at once, so a transaction-scoped advisory lock per workspace makes the others
 * wait for the first commit and then see it (Avenor's lesson: without it all but one insert fails).
 */
export async function ensureDefaults(tx: Tx): Promise<void> {
  const rows = await tx.execute(sql`select current_setting('app.workspace_id', true) as ws`);
  const ws = (rows.rows[0] as { ws: string | null } | undefined)?.ws;
  if (!ws) throw new Error("no workspace is set for this transaction");
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`crm.defaults:${ws}`}, 0))`);

  const [pipeline] = await tx.select({ id: pipelines.id }).from(pipelines).limit(1);
  if (!pipeline) {
    const id = newId("pip");
    await tx.insert(pipelines).values({ id, workspaceId: workspaceNow, name: DEFAULT_PIPELINE.name, isDefault: true });
    const open = DEFAULT_PIPELINE.stages;
    await tx.insert(pipelineStages).values([
      ...open.map((s, i) => ({
        id: newId("stg"),
        workspaceId: workspaceNow,
        pipelineId: id,
        name: s.name,
        nameAr: s.nameAr,
        kind: "open",
        position: i,
        probability: s.probability,
        requirements: [...s.requirements],
      })),
      {
        id: newId("stg"),
        workspaceId: workspaceNow,
        pipelineId: id,
        name: DEFAULT_PIPELINE.won.name,
        nameAr: DEFAULT_PIPELINE.won.nameAr,
        kind: "won",
        position: open.length,
        probability: 100,
        requirements: [],
      },
      {
        id: newId("stg"),
        workspaceId: workspaceNow,
        pipelineId: id,
        name: DEFAULT_PIPELINE.lost.name,
        nameAr: DEFAULT_PIPELINE.lost.nameAr,
        kind: "lost",
        position: open.length + 1,
        probability: 0,
        requirements: [],
      },
    ]);
  }
  const [reason] = await tx.select({ id: lostReasons.id }).from(lostReasons).limit(1);
  if (!reason) {
    await tx.insert(lostReasons).values(
      DEFAULT_LOST_REASONS.map((r) => ({
        id: newId("lrs"),
        workspaceId: workspaceNow,
        code: r.code,
        label: r.label,
        labelAr: r.labelAr,
      })),
    );
  }
}
