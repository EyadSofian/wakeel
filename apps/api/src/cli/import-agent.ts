/**
 * Ops CLI: create a v2 agent as an unpublished draft in a workspace, with its knowledge bases filled
 * from text, without a Studio session. Runs inside the api container on the host:
 *
 *   node --import tsx src/cli/import-agent.ts <bundle.json>
 *
 * The bundle: `{ workspaceId, ownerEmail, name, spec, knowledge: [{ key, name, description?, files:
 * [{ title, text }] }] }`. In `spec.knowledge[].kbId`, `"kb:<key>"` names a knowledge base of the
 * bundle; the script replaces it with the id it creates. Nothing is published, no connection is
 * made, and secrets are left for a person to set. Every write goes through `withWorkspace` and the
 * same repository functions and queue the api uses.
 */
import { readFileSync } from "node:fs";
import { AgentSpec } from "@wakeel/contracts";
import { createAgent, createDatabase, createKnowledgeBase, createSource, saveAgentDraft, sql } from "@wakeel/db";
import { Queue } from "bullmq";

import { z } from "zod";

const Bundle = z.object({
  workspaceId: z.string().startsWith("ws_"),
  ownerEmail: z.string().email(),
  name: z.string().min(1).max(80),
  spec: z.record(z.string(), z.unknown()),
  embeddingModel: z.string().default("openai:text-embedding-3-large"),
  knowledge: z
    .array(
      z.object({
        key: z.string().min(1),
        name: z.string().min(1).max(80),
        description: z.string().max(1000).optional(),
        files: z.array(z.object({ title: z.string().min(1).max(200), text: z.string().min(1).max(200_000) })),
      }),
    )
    .default([]),
});

function slugFor(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${base || "agent"}-${Date.now().toString(36)}`;
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error("Usage: import-agent.ts <bundle.json>");
  const bundle = Bundle.parse(JSON.parse(readFileSync(path, "utf8")));
  const url = process.env["DATABASE_URL"];
  const redisUrl = process.env["REDIS_URL"];
  if (!url || !redisUrl) throw new Error("DATABASE_URL and REDIS_URL must be set");
  const db = createDatabase({ url, maxConnections: 2, applicationName: "import-agent" });
  const queue = new Queue("kb-sync", { connection: { url: redisUrl, maxRetriesPerRequest: null } });

  const created = await db.withWorkspace(bundle.workspaceId, async (tx) => {
    const owner = await tx.execute(
      sql`select u.id from memberships m join users u on u.id = m.user_id where lower(u.email) = lower(${bundle.ownerEmail})`,
    );
    const ownerId = owner.rows[0]?.["id"];
    if (typeof ownerId !== "string") throw new Error(`${bundle.ownerEmail} is not a member of this workspace`);

    // The bot first, with no knowledge: knowledge bases belong to a bot.
    const first = AgentSpec.parse({ ...bundle.spec, knowledge: [] });
    const agent = await createAgent(tx, {
      name: bundle.name,
      slug: slugFor(bundle.name),
      spec: first,
      createdBy: ownerId,
    });

    const kbIds = new Map<string, string>();
    const sources: string[] = [];
    for (const k of bundle.knowledge) {
      const kb = await createKnowledgeBase(tx, {
        botId: agent.botId,
        name: k.name,
        ...(k.description ? { description: k.description } : {}),
        embeddingModel: bundle.embeddingModel,
      });
      kbIds.set(`kb:${k.key}`, kb.id);
      for (const f of k.files) {
        const s = await createSource(tx, { kbId: kb.id, kind: "text", config: { title: f.title, text: f.text } });
        sources.push(s.id);
      }
    }

    const knowledge = ((bundle.spec["knowledge"] as Array<Record<string, unknown>> | undefined) ?? []).map((k) => {
      const ref = String(k["kbId"]);
      const id = kbIds.get(ref);
      if (!id) throw new Error(`spec.knowledge names ${ref}, which the bundle does not define`);
      return { ...k, kbId: id };
    });
    const draft = await saveAgentDraft(tx, {
      botId: agent.botId,
      expectedRev: agent.draft.rev,
      spec: { ...bundle.spec, knowledge },
      userId: ownerId,
    });
    return { botId: agent.botId, rev: draft.rev, kbIds: Object.fromEntries(kbIds), sources };
  });

  for (const sourceId of created.sources) {
    await queue.add(
      "sync",
      { workspaceId: bundle.workspaceId, sourceId },
      {
        jobId: sourceId,
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: true,
      },
    );
  }
  await queue.close();
  await db.close();
  process.stdout.write(`${JSON.stringify({ name: bundle.name, ...created, sources: created.sources.length })}\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
