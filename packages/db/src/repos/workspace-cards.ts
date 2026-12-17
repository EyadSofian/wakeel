import {
  AppError,
  newId,
  WorkspaceCardDefinition,
  type WorkspaceCardTool,
  WorkspaceCardVersion,
} from "@wakeel/contracts";
import { sql } from "drizzle-orm";
import type { Tx } from "../client";
import { currentWorkspace } from "./scope";
import { canonicalJson } from "./versions";

function cardRow(row: Record<string, unknown>): WorkspaceCardVersion {
  return WorkspaceCardVersion.parse({
    id: row["id"],
    version: row["version"],
    definition: row["definition"],
    publishedAt: new Date(String(row["published_at"])).toISOString(),
  });
}

export async function listWorkspaceCards(tx: Tx, limit: number, after?: string): Promise<WorkspaceCardVersion[]> {
  const result = await tx.execute(sql`
    select distinct on (id) id, version, definition, published_at
      from workspace_card_versions
     where workspace_id = ${currentWorkspace} ${after ? sql`and id < ${after}` : sql``}
     order by id desc, version desc
     limit ${limit}
  `);
  return result.rows.map(cardRow);
}

export async function getWorkspaceCard(tx: Tx, id: string, version: number): Promise<WorkspaceCardVersion> {
  const result = await tx.execute(sql`
    select id, version, definition, published_at from workspace_card_versions
    where workspace_id = ${currentWorkspace} and id = ${id} and version = ${version}
  `);
  const row = result.rows[0];
  if (!row) throw new AppError("not_found");
  return cardRow(row);
}

export async function publishWorkspaceCard(
  tx: Tx,
  input: { definition: WorkspaceCardDefinition; previous?: { id: string; version: number } | undefined },
): Promise<WorkspaceCardVersion> {
  const definition = WorkspaceCardDefinition.parse(input.definition);
  const previous = input.previous ? await getWorkspaceCard(tx, input.previous.id, input.previous.version) : undefined;
  if (previous && previous.definition.tool.name !== definition.tool.name) {
    throw new AppError(
      "validation_failed",
      {},
      { detail: "Keep the original tool name when publishing a new version." },
    );
  }
  const id = previous?.id ?? newId("wcard");
  const version = (previous?.version ?? 0) + 1;
  const result = await tx.execute(sql`
    insert into workspace_card_versions (workspace_id, id, version, tool_name, definition)
    values (${currentWorkspace}, ${id}, ${version}, ${definition.tool.name}, ${JSON.stringify(definition)}::jsonb)
    on conflict do nothing
    returning id, version, definition, published_at
  `);
  const row = result.rows[0];
  if (!row) throw new AppError("revision_conflict");
  return cardRow(row);
}

/** A client may configure published settings and choose a local tool name. The snapshot is pinned. */
export async function assertWorkspaceCardBindings(tx: Tx, tools: readonly WorkspaceCardTool[]): Promise<void> {
  const checked = new Map<string, WorkspaceCardDefinition>();
  for (const { card, ...tool } of tools) {
    if (!card) continue;
    const key = `${card.id}:${card.version}`;
    let definition = checked.get(key);
    if (!definition) {
      definition = (await getWorkspaceCard(tx, card.id, card.version)).definition;
      checked.set(key, definition);
    }
    if (
      card.label !== definition.label ||
      canonicalJson(card.output) !== canonicalJson(definition.output) ||
      canonicalJson(card.settings) !== canonicalJson(definition.settings) ||
      canonicalJson({ ...tool, name: definition.tool.name }) !== canonicalJson(definition.tool)
    ) {
      throw new AppError(
        "validation_failed",
        {},
        { detail: "Use the published card definition and change its settings only." },
      );
    }
  }
}
