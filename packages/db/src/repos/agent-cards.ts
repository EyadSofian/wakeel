import { AgentCard, AppError, type CardManifest, CardManifest as CardManifestSchema, newId } from "@wakeel/contracts";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { agentCards } from "../schema/cards";
import { currentWorkspace } from "./scope";

/**
 * Cards a workspace made (ADR-116). The manifest is parsed with its schema on the way in and on the
 * way out, so a row nobody can read back is never stored. Tenant queries only: callers use
 * `withWorkspace`.
 */

type Row = typeof agentCards.$inferSelect;

const present = (r: Row): AgentCard =>
  AgentCard.parse({
    id: r.id,
    revision: r.revision,
    version: r.version,
    status: r.status,
    manifest: r.manifest,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });

const unique = (error: unknown): boolean => {
  let e: unknown = error;
  while (e instanceof Error) {
    if ((e as { code?: string }).code === "23505") return true;
    e = e.cause;
  }
  return false;
};

export async function listCards(tx: Tx, options: { publishedOnly?: boolean } = {}): Promise<AgentCard[]> {
  const rows = await tx
    .select()
    .from(agentCards)
    .where(options.publishedOnly ? eq(agentCards.status, "published") : undefined)
    .orderBy(asc(agentCards.category), asc(agentCards.name));
  return rows.map(present);
}

export async function getCard(tx: Tx, id: string): Promise<AgentCard> {
  const [row] = await tx.select().from(agentCards).where(eq(agentCards.id, id));
  if (!row) throw new AppError("not_found");
  return present(row);
}

export async function createCard(
  tx: Tx,
  input: { manifest: CardManifest; publish: boolean; userId: string | null },
): Promise<AgentCard> {
  const manifest = CardManifestSchema.parse(input.manifest);
  try {
    const [row] = await tx
      .insert(agentCards)
      .values({
        id: newId("acd"),
        workspaceId: currentWorkspace,
        name: manifest.name,
        category: manifest.category,
        pack: manifest.pack,
        status: input.publish ? "published" : "draft",
        manifest: manifest as unknown as Record<string, unknown>,
        createdBy: input.userId,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return present(row);
  } catch (error) {
    if (unique(error)) throw new AppError("card_name_taken");
    throw error;
  }
}

/**
 * Saves a new manifest. A published card gets the next version each time, so an agent that was
 * given version 2 can be told version 3 exists; a draft stays at its version until it is published.
 */
export async function updateCard(
  tx: Tx,
  id: string,
  input: { manifest: CardManifest; publish: boolean },
  expectedRevision: number,
): Promise<AgentCard> {
  const manifest = CardManifestSchema.parse(input.manifest);
  const [cur] = await tx.select().from(agentCards).where(eq(agentCards.id, id)).for("update");
  if (!cur) throw new AppError("not_found");
  if (cur.revision !== expectedRevision)
    throw new AppError("revision_conflict", {}, { current: { rev: cur.revision, doc: present(cur) } });
  const bump = cur.status === "published" || input.publish;
  try {
    const [row] = await tx
      .update(agentCards)
      .set({
        name: manifest.name,
        category: manifest.category,
        pack: manifest.pack,
        status: input.publish ? "published" : cur.status,
        manifest: manifest as unknown as Record<string, unknown>,
        version: bump && cur.status === "published" ? sql`${agentCards.version} + 1` : cur.version,
        revision: sql`${agentCards.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(agentCards.id, id)))
      .returning();
    if (!row) throw new AppError("not_found");
    return present(row);
  } catch (error) {
    if (unique(error)) throw new AppError("card_name_taken");
    throw error;
  }
}

export async function deleteCard(tx: Tx, id: string): Promise<void> {
  const rows = await tx.delete(agentCards).where(eq(agentCards.id, id)).returning({ id: agentCards.id });
  if (rows.length === 0) throw new AppError("not_found");
}
