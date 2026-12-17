import {
  AppError,
  type Company,
  type CreateCompanyRequest,
  type CreateCustomFieldRequest,
  type CreateLabelRequest,
  type CustomFieldDef,
  type Json,
  type Label,
  type LostReason,
  newId,
  type UpdateCompanyRequest,
  type UpdateLabelRequest,
} from "@wakeel/contracts";
import {
  channelIdentities,
  companies,
  contacts,
  customFieldDefs,
  deals,
  inboxThreads,
  labels,
  lostReasons,
  recordLabels,
  type Tx,
} from "@wakeel/db";
import { contactSearchText } from "@wakeel/inbox";
import { and, asc, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { ensureDefaults } from "./defaults";
import { workspaceNow } from "./ids";
import { checkRevision, isUniqueViolation } from "./issues";

/** Companies, labels, custom field definitions and lost reasons (ADR-115 §1). */

// Companies --------------------------------------------------------------------------------------

const toCompany = (r: typeof companies.$inferSelect, contactCount: number): Company => ({
  id: r.id as Company["id"],
  name: r.name,
  domain: r.domain,
  industry: r.industry,
  city: r.city,
  countryCode: r.countryCode,
  contactCount,
  createdAt: r.createdAt.toISOString(),
});

const counts = async (tx: Tx, ids: string[]) => {
  if (ids.length === 0) return new Map<string, number>();
  const rows = await tx
    .select({ id: contacts.companyId, n: sql<number>`count(*)::int` })
    .from(contacts)
    .where(and(inArray(contacts.companyId, ids), eq(contacts.status, "active")))
    .groupBy(contacts.companyId);
  return new Map(rows.map((r) => [r.id ?? "", r.n]));
};

export async function createCompany(tx: Tx, input: CreateCompanyRequest): Promise<Company> {
  const [row] = await tx
    .insert(companies)
    .values({
      id: newId("co"),
      workspaceId: workspaceNow,
      name: input.name,
      domain: input.domain ?? null,
      industry: input.industry ?? null,
      city: input.city ?? null,
      countryCode: input.countryCode ?? null,
      searchText: contactSearchText({ displayName: [input.name, input.domain].filter(Boolean).join(" ") }),
    })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return toCompany(row, 0);
}

export async function updateCompany(tx: Tx, id: string, patch: UpdateCompanyRequest): Promise<Company> {
  const [cur] = await tx.select().from(companies).where(eq(companies.id, id)).for("update");
  if (!cur) throw new AppError("not_found");
  const name = patch.name ?? cur.name;
  const domain = patch.domain === undefined ? cur.domain : patch.domain;
  const [row] = await tx
    .update(companies)
    .set({
      name,
      domain,
      industry: patch.industry === undefined ? cur.industry : patch.industry,
      city: patch.city === undefined ? cur.city : patch.city,
      countryCode: patch.countryCode === undefined ? cur.countryCode : patch.countryCode,
      searchText: contactSearchText({ displayName: [name, domain].filter(Boolean).join(" ") }),
      updatedAt: sql`now()`,
    })
    .where(eq(companies.id, id))
    .returning();
  if (!row) throw new AppError("not_found");
  return toCompany(row, (await counts(tx, [id])).get(id) ?? 0);
}

export async function getCompany(tx: Tx, id: string): Promise<Company> {
  const [row] = await tx.select().from(companies).where(eq(companies.id, id));
  if (!row) throw new AppError("not_found");
  return toCompany(row, (await counts(tx, [id])).get(id) ?? 0);
}

export async function listCompanies(
  tx: Tx,
  query: { search?: string; limit: number; cursor?: { createdAt: Date; id: string } },
): Promise<Company[]> {
  const needle = query.search ? contactSearchText({ displayName: query.search }) : undefined;
  const rows = await tx
    .select()
    .from(companies)
    .where(
      and(
        needle ? sql`${companies.searchText} like ${`%${needle.replace(/[\\%_]/g, "\\$&")}%`}` : undefined,
        query.cursor
          ? or(
              lt(companies.createdAt, query.cursor.createdAt),
              and(eq(companies.createdAt, query.cursor.createdAt), lt(companies.id, query.cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(companies.createdAt), desc(companies.id))
    .limit(query.limit + 1);
  const c = await counts(
    tx,
    rows.map((r) => r.id),
  );
  return rows.map((r) => toCompany(r, c.get(r.id) ?? 0));
}

// Labels -----------------------------------------------------------------------------------------

const toLabel = (r: typeof labels.$inferSelect, usage?: { contacts: number; deals: number }): Label => ({
  id: r.id as Label["id"],
  name: r.name,
  colour: r.colour as Label["colour"],
  appliesTo: r.appliesTo as Label["appliesTo"],
  revision: r.revision,
  contactCount: usage?.contacts ?? null,
  dealCount: usage?.deals ?? null,
});

export async function listLabels(tx: Tx, includeUsage = false): Promise<Label[]> {
  const rows = await tx
    .select()
    .from(labels)
    .orderBy(asc(sql`lower(${labels.name})`));
  if (!includeUsage) return rows.map((r) => toLabel(r));
  const usage = await tx
    .select({ labelId: recordLabels.labelId, entity: recordLabels.entity, n: sql<number>`count(*)::int` })
    .from(recordLabels)
    .groupBy(recordLabels.labelId, recordLabels.entity);
  return rows.map((r) =>
    toLabel(r, {
      contacts: usage.find((u) => u.labelId === r.id && u.entity === "contact")?.n ?? 0,
      deals: usage.find((u) => u.labelId === r.id && u.entity === "deal")?.n ?? 0,
    }),
  );
}

export async function createLabel(tx: Tx, input: CreateLabelRequest): Promise<Label> {
  try {
    const [row] = await tx
      .insert(labels)
      .values({
        id: newId("lbl"),
        workspaceId: workspaceNow,
        name: input.name,
        colour: input.colour,
        appliesTo: input.appliesTo,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return toLabel(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("label_name_taken");
    throw error;
  }
}

export async function updateLabel(
  tx: Tx,
  id: string,
  input: UpdateLabelRequest,
  expectedRevision: number,
): Promise<Label> {
  const [cur] = await tx.select().from(labels).where(eq(labels.id, id)).for("update");
  if (!cur) throw new AppError("not_found");
  checkRevision(cur.revision, expectedRevision, toLabel(cur));
  try {
    const [row] = await tx
      .update(labels)
      .set({
        name: input.name,
        colour: input.colour,
        appliesTo: input.appliesTo,
        revision: sql`${labels.revision} + 1`,
      })
      .where(eq(labels.id, id))
      .returning();
    if (!row) throw new AppError("not_found");
    return toLabel(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("label_name_taken");
    throw error;
  }
}

export async function deleteLabel(tx: Tx, id: string, expectedRevision: number): Promise<void> {
  const [cur] = await tx.select().from(labels).where(eq(labels.id, id)).for("update");
  if (!cur) throw new AppError("not_found");
  checkRevision(cur.revision, expectedRevision, toLabel(cur));
  await tx.delete(labels).where(eq(labels.id, id));
}

/** Replaces a record's labels. A label only applies to the kinds of record its `appliesTo` allows. */
export async function setRecordLabels(
  tx: Tx,
  entity: "contact" | "deal",
  recordId: string,
  labelIds: string[],
): Promise<void> {
  const unique = [...new Set(labelIds)];
  if (unique.length > 0) {
    const found = await tx.select().from(labels).where(inArray(labels.id, unique));
    if (found.length !== unique.length) throw new AppError("not_found", {}, { detail: "A label does not exist." });
    const wrong = found.find((l) => l.appliesTo !== "both" && l.appliesTo !== entity);
    if (wrong)
      throw new AppError(
        "validation_failed",
        {},
        {
          errors: [
            { path: "labelIds", code: "wrong_kind", message: `${wrong.name} does not apply to this kind of record.` },
          ],
        },
      );
  }
  await tx.delete(recordLabels).where(and(eq(recordLabels.entity, entity), eq(recordLabels.recordId, recordId)));
  if (unique.length > 0) {
    await tx
      .insert(recordLabels)
      .values(unique.map((labelId) => ({ workspaceId: workspaceNow, entity, recordId, labelId })));
  }
}

export async function labelIdsOf(
  tx: Tx,
  entity: "contact" | "deal",
  recordIds: string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (recordIds.length === 0) return out;
  const rows = await tx
    .select({ recordId: recordLabels.recordId, labelId: recordLabels.labelId })
    .from(recordLabels)
    .where(and(eq(recordLabels.entity, entity), inArray(recordLabels.recordId, recordIds)));
  for (const r of rows) out.set(r.recordId, [...(out.get(r.recordId) ?? []), r.labelId]);
  return out;
}

// Custom fields ----------------------------------------------------------------------------------

const toField = (r: typeof customFieldDefs.$inferSelect): CustomFieldDef => ({
  id: r.id as CustomFieldDef["id"],
  entity: r.entity as CustomFieldDef["entity"],
  key: r.key,
  label: r.label,
  labelAr: r.labelAr,
  type: r.type as CustomFieldDef["type"],
  options: r.options,
  required: r.required,
  archived: r.archived,
});

export async function listCustomFields(tx: Tx, entity?: string): Promise<CustomFieldDef[]> {
  const rows = await tx
    .select()
    .from(customFieldDefs)
    .where(entity ? eq(customFieldDefs.entity, entity) : undefined)
    .orderBy(asc(customFieldDefs.entity), asc(customFieldDefs.createdAt));
  return rows.map(toField);
}

export async function createCustomField(tx: Tx, input: CreateCustomFieldRequest): Promise<CustomFieldDef> {
  if (input.type === "select" && input.options.length === 0) {
    throw new AppError(
      "validation_failed",
      {},
      { errors: [{ path: "options", code: "required", message: "Add at least one option for a select field." }] },
    );
  }
  try {
    const [row] = await tx
      .insert(customFieldDefs)
      .values({
        id: newId("cfd"),
        workspaceId: workspaceNow,
        entity: input.entity,
        key: input.key,
        label: input.label,
        labelAr: input.labelAr ?? null,
        type: input.type,
        options: input.options,
        required: input.required,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return toField(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("custom_field_key_taken");
    throw error;
  }
}

export async function archiveCustomField(tx: Tx, id: string): Promise<CustomFieldDef> {
  const [row] = await tx.update(customFieldDefs).set({ archived: true }).where(eq(customFieldDefs.id, id)).returning();
  if (!row) throw new AppError("not_found");
  return toField(row);
}

/**
 * Merges `updates` into the stored values after checking each against its definition: the type,
 * the options of a select, and required fields (a `null` clears a key, a required field cannot be
 * cleared). Unknown and archived keys are refused.
 */
export async function mergeCustomFields(
  tx: Tx,
  entity: "contact" | "deal" | "company",
  existing: Record<string, Json>,
  updates: Record<string, Json>,
): Promise<Record<string, Json>> {
  const defs = (await listCustomFields(tx, entity)).filter((d) => !d.archived);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  const merged: Record<string, Json> = { ...existing };
  const errors: { path: string; code: string; message: string }[] = [];
  for (const [key, value] of Object.entries(updates)) {
    const def = byKey.get(key);
    if (!def) {
      errors.push({
        path: `customFields.${key}`,
        code: "unknown_field",
        message: `There is no custom field “${key}”.`,
      });
      continue;
    }
    if (value === null) {
      if (def.required)
        errors.push({ path: `customFields.${key}`, code: "required", message: `${def.label} is required.` });
      else delete merged[key];
      continue;
    }
    const ok =
      (def.type === "text" && typeof value === "string" && value.length <= 2000) ||
      (def.type === "number" && typeof value === "number" && Number.isFinite(value)) ||
      (def.type === "boolean" && typeof value === "boolean") ||
      (def.type === "date" &&
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value))) ||
      (def.type === "select" && typeof value === "string" && def.options.includes(value));
    if (!ok)
      errors.push({
        path: `customFields.${key}`,
        code: "invalid",
        message: `${def.label} is not a valid ${def.type}.`,
      });
    else merged[key] = value;
  }
  if (errors.length > 0) throw new AppError("custom_field_invalid", {}, { errors });
  return merged;
}

// Lost reasons -----------------------------------------------------------------------------------

const toReason = (r: typeof lostReasons.$inferSelect): LostReason => ({
  id: r.id as LostReason["id"],
  code: r.code,
  label: r.label,
  labelAr: r.labelAr,
  active: r.active,
});

export async function listLostReasons(tx: Tx): Promise<LostReason[]> {
  await ensureDefaults(tx);
  return (await tx.select().from(lostReasons).orderBy(asc(lostReasons.active), asc(lostReasons.code)))
    .map(toReason)
    .sort((a, b) => Number(b.active) - Number(a.active));
}

export async function createLostReason(
  tx: Tx,
  input: { code: string; label: string; labelAr: string },
): Promise<LostReason> {
  try {
    const [row] = await tx
      .insert(lostReasons)
      .values({ id: newId("lrs"), workspaceId: workspaceNow, ...input })
      .returning();
    if (!row) throw new Error("insert returned no row");
    return toReason(row);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("lost_reason_code_taken");
    throw error;
  }
}

/** A reason is never deleted: deals refer to it by code. Retiring it only stops new losses from using it. */
export async function updateLostReason(
  tx: Tx,
  id: string,
  input: { label: string; labelAr: string; active: boolean },
): Promise<LostReason> {
  const [row] = await tx.update(lostReasons).set(input).where(eq(lostReasons.id, id)).returning();
  if (!row) throw new AppError("not_found");
  return toReason(row);
}

export async function dealsUsingReason(tx: Tx, code: string): Promise<number> {
  const [r] = await tx.select({ n: sql<number>`count(*)::int` }).from(deals).where(eq(deals.lostReasonCode, code));
  return r?.n ?? 0;
}

// The customer of an agent conversation -------------------------------------------------------------

/**
 * The inbox thread an agent conversation answers and the saved contact behind it (ADR-115 §5), or
 * `undefined` when the conversation is not in the inbox or its customer is not saved as a contact.
 */
export async function contactOfConversation(
  tx: Tx,
  conversationId: string,
): Promise<
  { threadId: string; contact: typeof contacts.$inferSelect } | { threadId: string | undefined; contact: undefined }
> {
  const [thread] = await tx.select().from(inboxThreads).where(eq(inboxThreads.agentConversationId, conversationId));
  if (!thread) return { threadId: undefined, contact: undefined };
  const [identity] = await tx.select().from(channelIdentities).where(eq(channelIdentities.id, thread.identityId));
  if (!identity?.contactId) return { threadId: thread.id, contact: undefined };
  const [contact] = await tx
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, identity.contactId), eq(contacts.status, "active")));
  return contact ? { threadId: thread.id, contact } : { threadId: thread.id, contact: undefined };
}
