import {
  AppError,
  type Channel,
  type ChannelKind,
  type CreateChannelRequest,
  type Json,
  newId,
  type UpdateChannelRequest,
} from "@wakeel/contracts";
import { bots, bridgeConnections, inboxChannels, type Keyring, open, seal, type Tx } from "@wakeel/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { workspaceNow } from "./ids";

/**
 * Channels and their sealed secrets (ADR-114). A channel's provider secrets are one JSON object
 * sealed with the platform keyring and bound to the row, so a copied ciphertext opens nowhere else
 * and no read of a channel list can carry a secret by accident.
 */

const aadFor = (workspaceId: string, channelId: string) => `inbox_channels:${workspaceId}:${channelId}`;

export type ChannelRow = typeof inboxChannels.$inferSelect;

/** The public address a provider posts to, or the script a site embeds. */
export function channelWebhookUrl(kind: ChannelKind, id: string, publicBase: string): string | null {
  const base = publicBase.replace(/\/+$/, "");
  switch (kind) {
    case "simulator":
      return null;
    case "web_chat":
      return `${base}/chat/v1/${id}.js`;
    default:
      return `${base}/hooks/${kind}/v1/${id}`;
  }
}

export const toChannel = (row: ChannelRow, publicBase: string): Channel => ({
  id: row.id as Channel["id"],
  kind: row.kind as ChannelKind,
  name: row.name,
  status: row.status as Channel["status"],
  health: row.health as Channel["health"],
  healthDetail: row.healthDetail,
  botId: row.botId as Channel["botId"],
  bridgeConnectionId: row.bridgeConnectionId as Channel["bridgeConnectionId"],
  settings: row.settings as Record<string, Json>,
  hasSecrets: row.secretsCiphertext !== null,
  webhookUrl: channelWebhookUrl(row.kind as ChannelKind, row.id, publicBase),
  lastReceivedAt: row.lastReceivedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
});

/**
 * An agent's internal Bridge connection for a channel: `kind = 'inbox'`, no webhook, nothing that
 * can be called from outside (ADR-113 §1). Created with the channel, or when an agent is attached.
 */
async function ensureInternalConnection(tx: Tx, botId: string, channelName: string): Promise<string> {
  const [bot] = await tx.select({ id: bots.id }).from(bots).where(eq(bots.id, botId));
  if (!bot) throw new AppError("not_found", {}, { detail: "That agent does not exist in this workspace." });
  const id = newId("conn");
  await tx.insert(bridgeConnections).values({
    id,
    workspaceId: workspaceNow,
    botId,
    name: `Inbox: ${channelName}`.slice(0, 100),
    target: "production",
    kind: "inbox",
  });
  return id;
}

export async function createChannel(
  tx: Tx,
  keyring: Keyring,
  input: CreateChannelRequest,
  publicBase: string,
): Promise<Channel> {
  const id = newId("chn");
  const connectionId = input.botId ? await ensureInternalConnection(tx, input.botId, input.name) : null;
  const hasSecrets = Object.keys(input.secrets).length > 0;
  const workspaceId = await currentWorkspaceId(tx);
  const sealed = hasSecrets ? seal(keyring, JSON.stringify(input.secrets), aadFor(workspaceId, id)) : undefined;
  const [row] = await tx
    .insert(inboxChannels)
    .values({
      id,
      workspaceId: workspaceNow,
      kind: input.kind,
      name: input.name,
      botId: input.botId ?? null,
      bridgeConnectionId: connectionId,
      settings: input.settings,
      ...(sealed ? { secretsCiphertext: sealed.ciphertext, secretsKeyVersion: sealed.keyVersion } : {}),
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return toChannel(row, publicBase);
}

async function currentWorkspaceId(tx: Tx): Promise<string> {
  const result = await tx.execute(sql`select current_setting('app.workspace_id', true) as ws`);
  const ws = (result.rows[0] as { ws: string | null } | undefined)?.ws;
  if (!ws) throw new Error("no workspace is set for this transaction");
  return ws;
}

export async function getChannelRow(tx: Tx, id: string): Promise<ChannelRow> {
  const [row] = await tx.select().from(inboxChannels).where(eq(inboxChannels.id, id));
  if (!row) throw new AppError("not_found");
  return row;
}

export async function getChannel(tx: Tx, id: string, publicBase: string): Promise<Channel> {
  return toChannel(await getChannelRow(tx, id), publicBase);
}

export async function listChannels(tx: Tx, publicBase: string): Promise<Channel[]> {
  const rows = await tx.select().from(inboxChannels).orderBy(asc(inboxChannels.createdAt), asc(inboxChannels.id));
  return rows.map((r) => toChannel(r, publicBase));
}

/** The channel's secrets in plaintext, for a driver call only. Never returned by an API. */
export async function openChannelSecrets(
  tx: Tx,
  keyring: Keyring,
  channel: ChannelRow,
): Promise<Record<string, string>> {
  if (channel.secretsCiphertext === null || channel.secretsKeyVersion === null) return {};
  const plain = open(
    keyring,
    { ciphertext: channel.secretsCiphertext, keyVersion: channel.secretsKeyVersion },
    aadFor(channel.workspaceId, channel.id),
  ).toString("utf8");
  return JSON.parse(plain) as Record<string, string>;
}

export async function updateChannel(
  tx: Tx,
  keyring: Keyring,
  id: string,
  patch: UpdateChannelRequest,
  publicBase: string,
): Promise<Channel> {
  const current = await getChannelRow(tx, id);
  let connectionId = current.bridgeConnectionId;
  if (patch.botId !== undefined) {
    // Re-pointing a channel keeps its one internal connection per agent; a new agent gets a new one.
    connectionId =
      patch.botId === null ? null : await ensureInternalConnection(tx, patch.botId, patch.name ?? current.name);
  }
  let secrets: { secretsCiphertext: Buffer; secretsKeyVersion: number } | undefined;
  if (patch.secrets && Object.keys(patch.secrets).length > 0) {
    // A patch adds or replaces keys; it never needs the old values sent back.
    const merged = { ...(await openChannelSecrets(tx, keyring, current)), ...patch.secrets };
    const sealed = seal(keyring, JSON.stringify(merged), aadFor(current.workspaceId, id));
    secrets = { secretsCiphertext: sealed.ciphertext, secretsKeyVersion: sealed.keyVersion };
  }
  const [row] = await tx
    .update(inboxChannels)
    .set({
      ...(patch.name ? { name: patch.name } : {}),
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.botId !== undefined ? { botId: patch.botId, bridgeConnectionId: connectionId } : {}),
      ...(patch.settings ? { settings: patch.settings } : {}),
      ...(secrets ?? {}),
      updatedAt: sql`now()`,
    })
    .where(eq(inboxChannels.id, id))
    .returning();
  if (!row) throw new AppError("not_found");
  return toChannel(row, publicBase);
}

export async function deleteChannel(tx: Tx, id: string): Promise<void> {
  const row = await getChannelRow(tx, id);
  await tx.delete(inboxChannels).where(eq(inboxChannels.id, id));
  if (row.bridgeConnectionId) {
    await tx
      .delete(bridgeConnections)
      .where(and(eq(bridgeConnections.id, row.bridgeConnectionId), eq(bridgeConnections.kind, "inbox")));
  }
}

export async function recordChannelReceived(tx: Tx, id: string, now: Date): Promise<void> {
  await tx.update(inboxChannels).set({ lastReceivedAt: now }).where(eq(inboxChannels.id, id));
}

export async function setChannelHealth(
  tx: Tx,
  id: string,
  health: "unknown" | "healthy" | "warning" | "error",
  detail: string | null,
): Promise<void> {
  await tx
    .update(inboxChannels)
    .set({ health, healthDetail: detail?.slice(0, 500) ?? null, updatedAt: sql`now()` })
    .where(eq(inboxChannels.id, id));
}
