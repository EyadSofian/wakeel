import { createHash } from "node:crypto";
import { newId } from "@wakeel/contracts";
import { channelReceipts, type Tx } from "@wakeel/db";
import { and, eq, sql } from "drizzle-orm";
import { workspaceNow } from "./ids";

/**
 * Raw verified webhook bodies, stored before the provider is answered (ADR-114 §2). The hash makes
 * a replay a no-op; a failed receipt keeps its code and attempts so it shows in the channel health.
 */

export const MAX_RECEIPT_ATTEMPTS = 5;

export const hashBody = (body: string): string => createHash("sha256").update(body, "utf8").digest("hex");

/** Returns the receipt id, or `null` when this exact body was already stored for the channel. */
export async function storeReceipt(tx: Tx, channelId: string, body: string): Promise<string | null> {
  const id = newId("rcp");
  const rows = await tx
    .insert(channelReceipts)
    .values({ id, workspaceId: workspaceNow, channelId, payloadHash: hashBody(body), body })
    .onConflictDoNothing({ target: [channelReceipts.channelId, channelReceipts.payloadHash] })
    .returning({ id: channelReceipts.id });
  return rows[0]?.id ?? null;
}

export async function leaseReceipt(tx: Tx, receiptId: string, now: Date, leaseSeconds = 120) {
  const [row] = await tx.select().from(channelReceipts).where(eq(channelReceipts.id, receiptId)).for("update");
  if (!row || (row.status !== "pending" && row.status !== "processing")) return null;
  if (row.leaseUntil && row.leaseUntil > now) return null;
  const [leased] = await tx
    .update(channelReceipts)
    .set({
      status: "processing",
      attempts: sql`${channelReceipts.attempts} + 1`,
      leaseUntil: new Date(now.getTime() + leaseSeconds * 1000),
    })
    .where(eq(channelReceipts.id, receiptId))
    .returning();
  return leased ?? null;
}

export async function finishReceipt(
  tx: Tx,
  receiptId: string,
  result: { ok: true } | { ok: false; code: string },
  now: Date,
): Promise<void> {
  if (result.ok) {
    await tx
      .update(channelReceipts)
      .set({ status: "processed", errorCode: null, leaseUntil: null, processedAt: now })
      .where(eq(channelReceipts.id, receiptId));
    return;
  }
  const [row] = await tx
    .select({ attempts: channelReceipts.attempts })
    .from(channelReceipts)
    .where(eq(channelReceipts.id, receiptId));
  const exhausted = (row?.attempts ?? 0) >= MAX_RECEIPT_ATTEMPTS;
  await tx
    .update(channelReceipts)
    .set({
      status: exhausted ? "failed" : "pending",
      errorCode: result.code.slice(0, 100),
      // Back off a failed attempt so a poison body does not spin the worker.
      leaseUntil: exhausted ? null : new Date(now.getTime() + 30_000),
    })
    .where(and(eq(channelReceipts.id, receiptId)));
}
