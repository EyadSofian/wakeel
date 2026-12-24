import {
  AppError,
  type ConsentState,
  type Contact,
  type CreateContactRequest,
  type Json,
  newId,
  type UpdateContactRequest,
} from "@wakeel/contracts";
import { contacts, type Tx } from "@wakeel/db";
import { and, desc, eq, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { normalisePhone } from "../phone";
import { contactSearchText, searchQuery } from "../search";
import { workspaceNow } from "./ids";

/** Contacts are workspace-level (ADR-113). Every call runs inside `withWorkspace`. */

export interface PhoneContext {
  /** Digits of the workspace's default country code, for numbers typed without one ("20"). */
  defaultCountryCode?: string;
}

export const toContact = (row: typeof contacts.$inferSelect): Contact => ({
  id: row.id as Contact["id"],
  displayName: row.displayName,
  phoneE164: row.phoneE164,
  email: row.email,
  language: row.language as Contact["language"],
  ownerMembershipId: row.ownerMemberId as Contact["ownerMembershipId"],
  consent: row.consent as Contact["consent"],
  customFields: row.customFields as Record<string, Json>,
  status: row.status as Contact["status"],
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

function phoneOrThrow(raw: string | null | undefined, ctx: PhoneContext): string | null {
  if (raw === undefined || raw === null || raw.trim() === "") return null;
  const e164 = normalisePhone(raw, ctx.defaultCountryCode);
  if (e164 === null) {
    throw new AppError("invalid_phone");
  }
  return e164;
}

const isUniqueViolation = (error: unknown): boolean => {
  let current: unknown = error;
  while (current instanceof Error) {
    if ((current as { code?: string }).code === "23505") return true;
    current = current.cause;
  }
  return false;
};

export async function createContact(tx: Tx, input: CreateContactRequest, ctx: PhoneContext = {}): Promise<Contact> {
  const phone = phoneOrThrow(input.phone, ctx);
  try {
    const [row] = await tx
      .insert(contacts)
      .values({
        id: newId("ct"),
        workspaceId: workspaceNow,
        displayName: input.displayName,
        phoneE164: phone,
        email: input.email ?? null,
        language: input.language,
        ownerMemberId: input.ownerMembershipId ?? null,
        customFields: input.customFields,
        searchText: contactSearchText({ displayName: input.displayName, phone, email: input.email ?? null }),
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return toContact(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("contact_phone_taken");
    throw error;
  }
}

export async function getContact(tx: Tx, id: string): Promise<Contact> {
  const [row] = await tx.select().from(contacts).where(eq(contacts.id, id));
  if (!row) throw new AppError("not_found");
  return toContact(row);
}

export async function updateContact(
  tx: Tx,
  id: string,
  patch: UpdateContactRequest,
  ctx: PhoneContext = {},
): Promise<Contact> {
  const [current] = await tx.select().from(contacts).where(eq(contacts.id, id)).for("update");
  if (!current) throw new AppError("not_found");
  const phone = patch.phone === undefined ? current.phoneE164 : phoneOrThrow(patch.phone, ctx);
  const displayName = patch.displayName ?? current.displayName;
  const email = patch.email === undefined ? current.email : patch.email;
  try {
    const [row] = await tx
      .update(contacts)
      .set({
        displayName,
        phoneE164: phone,
        email,
        ...(patch.language ? { language: patch.language } : {}),
        ...(patch.ownerMembershipId !== undefined ? { ownerMemberId: patch.ownerMembershipId } : {}),
        ...(patch.customFields ? { customFields: patch.customFields } : {}),
        ...(patch.status ? { status: patch.status } : {}),
        searchText: contactSearchText({ displayName, phone, email }),
        updatedAt: sql`now()`,
      })
      .where(eq(contacts.id, id))
      .returning();
    if (!row) throw new AppError("not_found");
    return toContact(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("contact_phone_taken");
    throw error;
  }
}

/** Newest first, keyset-paged by (created_at, id). `search` goes through the shared normaliser. */
export async function listContacts(
  tx: Tx,
  query: { search?: string; limit: number; cursor?: { createdAt: Date; id: string } },
): Promise<Contact[]> {
  const needle = query.search ? searchQuery(query.search) : undefined;
  const rows = await tx
    .select()
    .from(contacts)
    .where(
      and(
        eq(contacts.status, "active"),
        needle ? sql`${contacts.searchText} like ${`%${needle.replace(/[\\%_]/g, "\\$&")}%`}` : undefined,
        query.cursor
          ? or(
              lt(contacts.createdAt, query.cursor.createdAt),
              and(eq(contacts.createdAt, query.cursor.createdAt), lt(contacts.id, query.cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(contacts.createdAt), desc(contacts.id))
    .limit(query.limit + 1);
  return rows.map(toContact);
}

/**
 * The contact behind a customer's message (ADR-134): the one with their number or address, or a new one.
 * Null for a customer the channel gives neither for. Both must come from the provider, never from text.
 */
export async function contactForCustomer(
  tx: Tx,
  customer: { phone: string | null; email: string | null; name: string | null },
): Promise<string | null> {
  const phone = customer.phone;
  const email =
    customer.email && z.email().max(254).safeParse(customer.email).success ? customer.email.toLowerCase() : null;
  const byPhone = async () => {
    // Archived too: the number is unique in the workspace, and a second contact could not have it.
    const [row] = phone ? await tx.select({ id: contacts.id }).from(contacts).where(eq(contacts.phoneE164, phone)) : [];
    return row?.id;
  };
  const known = (await byPhone()) ?? (email ? (await findContactByEmail(tx, email))?.id : undefined);
  if (known) return known;
  const displayName = (customer.name?.trim() || phone || email)?.slice(0, 200);
  if ((!phone && !email) || !displayName) return null;
  const [made] = await tx
    .insert(contacts)
    .values({
      id: newId("ct"),
      workspaceId: workspaceNow,
      displayName,
      phoneE164: phone,
      email,
      searchText: contactSearchText({ displayName, phone, email }),
    })
    .onConflictDoNothing()
    .returning({ id: contacts.id });
  // Nothing returned: another message from this number made the contact a moment ago.
  return made?.id ?? (await byPhone()) ?? null;
}

export async function findContactByEmail(tx: Tx, email: string): Promise<Contact | undefined> {
  const [row] = await tx
    .select()
    .from(contacts)
    .where(and(sql`lower(${contacts.email}) = ${email.toLowerCase()}`, eq(contacts.status, "active")))
    .limit(1);
  return row ? toContact(row) : undefined;
}

/** Sets the consent of one channel kind. Service replies stay allowed; automation reads this. */
export async function setConsent(tx: Tx, contactId: string, kind: string, state: ConsentState): Promise<void> {
  await tx
    .update(contacts)
    .set({
      consent: sql`${contacts.consent} || ${JSON.stringify({ [kind]: state })}::jsonb`,
      updatedAt: sql`now()`,
    })
    .where(eq(contacts.id, contactId));
}
