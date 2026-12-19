import { AppError, IntegrationConnection, IntegrationSettings, type IntegrationStatus, newId } from "@wakeel/contracts";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { type Keyring, open, seal } from "../crypto";
import { integrationConnections } from "../schema/integrations";
import { currentWorkspace } from "./scope";

/**
 * Integration connections (ADR-120 §1). The credentials are one JSON object sealed with the keyring
 * and bound to the row; no read path returns them except `openIntegrationSecrets`, which only the
 * connector runtime and the credential check call. Tenant queries only: callers use `withWorkspace`.
 */

type Row = typeof integrationConnections.$inferSelect;

const aadFor = (workspaceId: string, id: string) => `integration_connections:${workspaceId}:${id}`;

const present = (r: Row): IntegrationConnection =>
  IntegrationConnection.parse({
    id: r.id,
    revision: r.revision,
    provider: r.provider,
    name: r.name,
    settings: r.settings,
    status: r.status,
    statusDetail: r.statusDetail,
    lastCheckedAt: r.lastCheckedAt?.toISOString() ?? null,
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

async function scopedWorkspace(tx: Tx): Promise<string> {
  const result = await tx.execute(sql`select ${currentWorkspace} as ws`);
  const ws = (result.rows[0] as { ws: string | null } | undefined)?.ws;
  if (!ws) throw new Error("no workspace is set for this transaction");
  return ws;
}

/** Reads connections in stable ID order so renames cannot move a connection across pages. */
export async function listIntegrations(
  tx: Tx,
  page: { cursor?: string | undefined; limit: number },
): Promise<IntegrationConnection[]> {
  const rows = await tx
    .select()
    .from(integrationConnections)
    .where(page.cursor ? gt(integrationConnections.id, page.cursor) : undefined)
    .orderBy(asc(integrationConnections.id))
    .limit(page.limit);
  return rows.map(present);
}

export async function getIntegration(tx: Tx, id: string): Promise<IntegrationConnection> {
  const [row] = await tx.select().from(integrationConnections).where(eq(integrationConnections.id, id));
  if (!row) throw new AppError("not_found");
  return present(row);
}

/** Saves a connection whose credentials were already checked with the provider. */
export async function createIntegration(
  tx: Tx,
  keyring: Keyring,
  input: {
    provider: string;
    name: string;
    settings: Record<string, unknown>;
    secrets: Record<string, string>;
    userId: string | null;
    checkedAt: Date;
  },
): Promise<IntegrationConnection> {
  const workspaceId = await scopedWorkspace(tx);
  const id = newId("int");
  const sealed = seal(keyring, JSON.stringify(input.secrets), aadFor(workspaceId, id));
  try {
    const [row] = await tx
      .insert(integrationConnections)
      .values({
        id,
        workspaceId,
        provider: input.provider,
        name: input.name,
        settings: IntegrationSettings.parse(input.settings),
        secretsCiphertext: sealed.ciphertext,
        secretsKeyVersion: sealed.keyVersion,
        status: "connected",
        lastCheckedAt: input.checkedAt,
        createdBy: input.userId,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return present(row);
  } catch (error) {
    if (unique(error)) throw new AppError("integration_name_taken");
    throw error;
  }
}

/**
 * Renames a connection or replaces its credentials (already checked). The revision the editor saw
 * must still be current, so two people editing one connection cannot overwrite each other.
 */
export async function updateIntegration(
  tx: Tx,
  keyring: Keyring,
  id: string,
  revision: number,
  change: {
    name?: string;
    credentials?: { settings: Record<string, unknown>; secrets: Record<string, string>; checkedAt: Date };
  },
): Promise<IntegrationConnection> {
  const current = await getIntegration(tx, id);
  if (current.revision !== revision) throw new AppError("revision_conflict");
  const workspaceId = await scopedWorkspace(tx);
  const sealed = change.credentials
    ? seal(keyring, JSON.stringify(change.credentials.secrets), aadFor(workspaceId, id))
    : undefined;
  try {
    const [row] = await tx
      .update(integrationConnections)
      .set({
        ...(change.name !== undefined ? { name: change.name } : {}),
        ...(change.credentials && sealed
          ? {
              settings: IntegrationSettings.parse(change.credentials.settings),
              secretsCiphertext: sealed.ciphertext,
              secretsKeyVersion: sealed.keyVersion,
              status: "connected",
              statusDetail: null,
              lastCheckedAt: change.credentials.checkedAt,
            }
          : {}),
        revision: revision + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(integrationConnections.id, id), eq(integrationConnections.revision, revision)))
      .returning();
    if (!row) throw new AppError("revision_conflict");
    return present(row);
  } catch (error) {
    if (unique(error)) throw new AppError("integration_name_taken");
    throw error;
  }
}

/** Records the outcome of a check or a call: a failed refresh marks it expired, a rejection error. */
export async function setIntegrationStatus(
  tx: Tx,
  id: string,
  revision: number,
  status: IntegrationStatus,
  detail: string | null,
  checkedAt: Date,
): Promise<IntegrationConnection> {
  const [row] = await tx
    .update(integrationConnections)
    .set({ status, statusDetail: detail?.slice(0, 500) ?? null, lastCheckedAt: checkedAt, revision: revision + 1 })
    .where(and(eq(integrationConnections.id, id), eq(integrationConnections.revision, revision)))
    .returning();
  if (!row) throw new AppError("revision_conflict");
  return present(row);
}

/**
 * The provider and the opened credentials, for the connector runtime and the credential check only.
 * Never return the result to a client, log it or put it in a trace or a prompt (CLAUDE.md §9).
 */
export async function openIntegrationSecrets(
  tx: Tx,
  keyring: Keyring,
  id: string,
): Promise<{ provider: string; settings: Record<string, unknown>; secrets: Record<string, string> }> {
  const [row] = await tx.select().from(integrationConnections).where(eq(integrationConnections.id, id));
  if (!row) throw new AppError("not_found");
  const plain = open(
    keyring,
    { ciphertext: row.secretsCiphertext, keyVersion: row.secretsKeyVersion },
    aadFor(row.workspaceId, row.id),
  );
  return { provider: row.provider, settings: row.settings, secrets: JSON.parse(plain.toString("utf8")) };
}

export async function deleteIntegration(tx: Tx, id: string, revision?: number): Promise<void> {
  const deleted = await tx
    .delete(integrationConnections)
    .where(
      and(
        eq(integrationConnections.id, id),
        revision === undefined ? undefined : eq(integrationConnections.revision, revision),
      ),
    )
    .returning({ id: integrationConnections.id });
  if (deleted.length === 0) throw new AppError(revision === undefined ? "not_found" : "revision_conflict");
}
