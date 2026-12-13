import { type UsageCounts, type UsageKind, UsageOverview } from "@wakeel/contracts";
import { usageByDay } from "@wakeel/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requirePermission, type StudioDeps } from "../studio";

const Query = z.object({ days: z.enum(["7", "30", "90"]).default("30").transform(Number) });

const FIELD: Partial<Record<z.infer<typeof UsageKind>, keyof UsageCounts>> = {
  conversation: "conversations",
  llm_tokens: "llmTokens",
  embedding_tokens: "embeddingTokens",
  code_ms: "codeMs",
  webhook_deliveries: "webhookDeliveries",
};

const zero = (): UsageCounts => ({
  conversations: 0,
  llmTokens: 0,
  embeddingTokens: 0,
  codeMs: 0,
  webhookDeliveries: 0,
});
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * `GET /v1/workspaces/{id}/usage` (ADR-099 §6): the last 7, 30 or 90 UTC days, every day present
 * (zeros included, so a chart has no gaps). Emulator and eval traffic is reported as test, apart
 * from live, and never added to it.
 */
export async function usageRoutes(app: FastifyInstance, deps: StudioDeps): Promise<void> {
  app.get("/v1/workspaces/:workspaceId/usage", async (request, reply) => {
    const ctx = await requirePermission(deps, request, reply, "usage.read");
    const { days } = Query.parse(request.query);
    const now = deps.now();
    const until = isoDay(now);
    const from = isoDay(new Date(now.getTime() - (days - 1) * 86_400_000));
    const rows = await deps.db.withWorkspace(ctx.workspaceId, (tx) => usageByDay(tx, from, until));

    const byDay = new Map<string, { live: UsageCounts; test: UsageCounts }>();
    for (let i = 0; i < days; i++)
      byDay.set(isoDay(new Date(Date.parse(from) + i * 86_400_000)), { live: zero(), test: zero() });
    const agents = new Map<string, { conversations: number; llmTokens: number }>();
    for (const r of rows) {
      const field = FIELD[r.kind];
      const day = byDay.get(r.day);
      if (!field || !day) continue;
      day[r.mode === "live" ? "live" : "test"][field] += r.quantity;
      if (r.mode === "live" && r.botId && (field === "conversations" || field === "llmTokens")) {
        const agent = agents.get(r.botId) ?? { conversations: 0, llmTokens: 0 };
        agent[field] += r.quantity;
        agents.set(r.botId, agent);
      }
    }
    const body: z.infer<typeof UsageOverview> = {
      from,
      until,
      days: [...byDay].map(([day, counts]) => ({ day, ...counts })),
      agents: [...agents]
        .map(([botId, a]) => ({ botId, ...a }))
        .sort((x, y) => y.llmTokens - x.llmTokens || y.conversations - x.conversations),
    };
    return reply.header("cache-control", "no-store").send(UsageOverview.parse(body));
  });
}
