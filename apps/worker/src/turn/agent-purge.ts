import { AGENT_RESTORE_DAYS, type Database, purgeArchivedBots, workspaces } from "@wakeel/db";
import { audit } from "@wakeel/telemetry";

/**
 * The hourly `agent-purge` job (ADR-090): deletes every agent archived more than
 * AGENT_RESTORE_DAYS ago, one workspace at a time under its own RLS scope, and records each
 * deletion in that workspace's audit log. Safe to run again: a purged agent is gone, so a repeat
 * finds nothing.
 */
export async function purgeArchivedAgents(db: Database, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - AGENT_RESTORE_DAYS * 86_400_000);
  const tenants = await db.platform.select({ id: workspaces.id }).from(workspaces);
  let purged = 0;
  for (const tenant of tenants) {
    purged += await db.withWorkspace(tenant.id, async (tx) => {
      const gone = await purgeArchivedBots(tx, cutoff);
      for (const bot of gone) {
        await audit(
          tx,
          { type: "system" },
          {
            action: "bot.purged",
            target: { type: "bot", id: bot.id },
            meta: { name: bot.name, restoreDays: AGENT_RESTORE_DAYS },
          },
        );
      }
      return gone.length;
    });
  }
  return purged;
}
