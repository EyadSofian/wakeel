import { AppError, Json } from "@wakeel/contracts";
import { sql } from "drizzle-orm";
import type { Tx } from "../client";
import { currentWorkspace } from "./scope";

interface WriteIdentity {
  callKey: string;
  fingerprint: string;
}

type Claim = { kind: "claimed" } | { kind: "uncertain" } | { kind: "confirmed"; result: Json };

/** Claims one external write. The transaction must finish before the caller invokes egress. */
export async function claimConnectorWrite(tx: Tx, identity: WriteIdentity): Promise<Claim> {
  const { callKey, fingerprint } = identity;
  const inserted = await tx.execute(sql`
    insert into connector_write_receipts (workspace_id, call_key, fingerprint)
    values (${currentWorkspace}, ${callKey}, ${fingerprint})
    on conflict do nothing
    returning call_key
  `);
  if (inserted.rows.length === 1) return { kind: "claimed" };
  // A concurrent holder can finish between the insert and lookup. The failed claim still cannot dispatch.
  return (await findConnectorWrite(tx, identity)) ?? { kind: "uncertain" };
}

/** Reads the disposition of a replay before reauthenticating with the provider. */
export async function findConnectorWrite(
  tx: Tx,
  identity: WriteIdentity,
): Promise<Exclude<Claim, { kind: "claimed" }> | null> {
  const previous = await tx.execute<{ fingerprint: string; confirmed: boolean; result: unknown }>(sql`
    select fingerprint, confirmed, result from connector_write_receipts
    where workspace_id = ${currentWorkspace} and call_key = ${identity.callKey}
  `);
  const row = previous.rows[0];
  if (!row) {
    const busy = await tx.execute(sql`
      select 1 from connector_write_receipts
      where workspace_id = ${currentWorkspace} and fingerprint = ${identity.fingerprint} and not confirmed
    `);
    return busy.rows.length > 0 ? { kind: "uncertain" } : null;
  }
  if (row.fingerprint !== identity.fingerprint) throw new AppError("connector_write_conflict");
  return row.confirmed ? { kind: "confirmed", result: Json.parse(row.result) } : { kind: "uncertain" };
}

/** Frees a claim when the provider certainly did nothing, so the same write may be tried again. */
export async function releaseConnectorWrite(tx: Tx, identity: WriteIdentity): Promise<void> {
  await tx.execute(sql`
    delete from connector_write_receipts
    where workspace_id = ${currentWorkspace} and call_key = ${identity.callKey}
      and fingerprint = ${identity.fingerprint} and not confirmed
  `);
}

/** Stores only the validated and redacted result returned by the connector worker. */
export async function confirmConnectorWrite(tx: Tx, identity: WriteIdentity & { result: Json }): Promise<void> {
  const value = JSON.stringify(Json.parse(identity.result));
  const updated = await tx.execute(sql`
    update connector_write_receipts set confirmed = true, result = ${value}::jsonb
    where workspace_id = ${currentWorkspace} and call_key = ${identity.callKey}
      and fingerprint = ${identity.fingerprint} and not confirmed
    returning call_key
  `);
  if (updated.rows.length !== 1) throw new AppError("connector_write_conflict");
}
