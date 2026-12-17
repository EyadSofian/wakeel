import { type CycleStatus, type Handler, newId } from "@wakeel/contracts";
import { ownershipChanges, type Tx, threadCycles } from "@wakeel/db";
import { sql } from "drizzle-orm";
import type { CycleState, OwnershipDraft } from "../cycle";
import { workspaceNow } from "./ids";

export type CycleRow = typeof threadCycles.$inferSelect;

export const toState = (row: CycleRow): CycleState => ({
  status: row.status as CycleStatus,
  handler: row.handler as Handler,
  ownerId: row.ownerMemberId,
  aiPaused: row.aiPaused,
  snoozedUntil: row.snoozedUntil,
  snoozeUntilReply: row.snoozeUntilReply,
});

/** The columns a `CycleState` owns, ready for an update. */
export const stateColumns = (state: CycleState) => ({
  status: state.status,
  handler: state.handler,
  ownerMemberId: state.ownerId,
  aiPaused: state.aiPaused,
  snoozedUntil: state.snoozedUntil,
  snoozeUntilReply: state.snoozeUntilReply,
});

/** Appends the ownership history row for a change the rules reported. */
export async function recordOwnership(
  tx: Tx,
  cycleId: string,
  change: OwnershipDraft | null,
  actorMemberId: string | null,
): Promise<void> {
  if (change === null) return;
  await tx.insert(ownershipChanges).values({
    id: newId("own"),
    workspaceId: workspaceNow,
    cycleId,
    fromMemberId: change.fromOwnerId,
    toMemberId: change.toOwnerId,
    fromHandler: change.fromHandler,
    toHandler: change.toHandler,
    reason: change.reason,
    actorMemberId,
  });
}

export async function touchCycle(
  tx: Tx,
  cycleId: string,
  set: Partial<typeof threadCycles.$inferInsert>,
): Promise<void> {
  await tx
    .update(threadCycles)
    .set({ ...set, updatedAt: sql`now()` })
    .where(sql`${threadCycles.id} = ${cycleId}`);
}
