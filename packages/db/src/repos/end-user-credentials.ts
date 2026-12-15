import { and, eq, gt, sql } from "drizzle-orm";
import type { Tx } from "../client";
import { type Keyring, open, seal } from "../crypto";
import { endUserCredentials } from "../schema/runtime";
import { currentWorkspace } from "./scope";

/**
 * ADR-107 §2: the token a host app sends as `user.credential`, so HTTP tools can call its API as the
 * user. Sealed with the keyring and bound to its row; the plaintext leaves this module only to the
 * turn worker, which hands it to the HTTP port alone and scrubs it from everything it records.
 */

/** Bound to its row, so a copied ciphertext does not open for another user or workspace. */
const aadFor = (workspaceId: string, endUserId: string) => `end_user_credentials:${workspaceId}:${endUserId}`;

/** Stores (or with `value: null` deletes) the user's credential; a newer send replaces the old one. */
export async function putEndUserCredential(
  tx: Tx,
  keyring: Keyring,
  input:
    | { workspaceId: string; endUserId: string; connectionId: string; value: string; expiresAt: Date }
    | { workspaceId: string; endUserId: string; connectionId: string; value: null },
): Promise<void> {
  if (input.value === null) {
    await tx.delete(endUserCredentials).where(eq(endUserCredentials.endUserId, input.endUserId));
    return;
  }
  const sealed = seal(keyring, input.value, aadFor(input.workspaceId, input.endUserId));
  await tx
    .insert(endUserCredentials)
    .values({
      endUserId: input.endUserId,
      workspaceId: currentWorkspace,
      connectionId: input.connectionId,
      ciphertext: sealed.ciphertext,
      keyVersion: sealed.keyVersion,
      expiresAt: input.expiresAt,
    })
    .onConflictDoUpdate({
      target: endUserCredentials.endUserId,
      set: {
        ciphertext: sealed.ciphertext,
        keyVersion: sealed.keyVersion,
        expiresAt: input.expiresAt,
        updatedAt: sql`now()`,
      },
    });
}

/** The user's credential in plaintext, or `undefined` when there is none or it has expired. */
export async function openEndUserCredential(
  tx: Tx,
  keyring: Keyring,
  input: { workspaceId: string; endUserId: string; now: Date },
): Promise<string | undefined> {
  const [row] = await tx
    .select()
    .from(endUserCredentials)
    .where(and(eq(endUserCredentials.endUserId, input.endUserId), gt(endUserCredentials.expiresAt, input.now)));
  if (!row) return undefined;
  return open(
    keyring,
    { ciphertext: row.ciphertext, keyVersion: row.keyVersion },
    aadFor(input.workspaceId, input.endUserId),
  ).toString("utf8");
}
