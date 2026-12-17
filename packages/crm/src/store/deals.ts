import {
  AppError,
  type ChangeStageRequest,
  type CreateDealRequest,
  type Deal,
  type DealListQuery,
  type DealSummary,
  type Json,
  type LineItemInput,
  MAX_LINE_ITEMS,
  newId,
  type SetDealAttributesRequest,
  type TimelineItem,
  type UpdateDealDetailsRequest,
} from "@wakeel/contracts";
import {
  contacts,
  dealLineItems,
  dealNotes,
  dealStageChanges,
  deals,
  lostReasons,
  memberships,
  pipelineStages,
  pipelines,
  type Tx,
  tasks,
} from "@wakeel/db";
import { contactSearchText } from "@wakeel/inbox";
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { DealResult, DealState, HistoryDraft, StageInfo } from "../deal";
import * as rules from "../deal";
import { lineTotal, moneyIssue } from "../money";
import { ensureDefaults } from "./defaults";
import { workspaceNow } from "./ids";
import { checkRevision, raise } from "./issues";
import { labelIdsOf, mergeCustomFields, setRecordLabels } from "./records";

/**
 * Deals (ADR-115 §2): one transaction per change, the row locked, the pure rule applied, the
 * result and its history line written together. A member without `crm.read_all` sees only the deals
 * they own; a deal they cannot see is `not_found`, so ids cannot be probed.
 */

export interface Viewer {
  membershipId: string;
  seeAll: boolean;
}

/** Who is acting. An agent acts without a member; its changes are recorded with source `agent`. */
export interface Actor {
  membershipId: string | null;
  canOverride: boolean;
  source: "user" | "agent";
}

type DealRow = typeof deals.$inferSelect;
type StageRow = typeof pipelineStages.$inferSelect;

const stageInfo = (s: StageRow): StageInfo => ({
  id: s.id,
  pipelineId: s.pipelineId,
  name: s.name,
  kind: s.kind as StageInfo["kind"],
  archived: s.archived,
  requirements: s.requirements,
});

const stateOf = (d: DealRow, lineItemCount: number): DealState => ({
  status: d.status as DealState["status"],
  stageId: d.stageId,
  pipelineId: d.pipelineId,
  title: d.title,
  valueMinor: d.valueMinor,
  currency: d.currency,
  expectedCloseOn: d.expectedCloseOn,
  nextStep: d.nextStep,
  nextStepDueAt: d.nextStepDueAt,
  noNextStepReason: d.noNextStepReason,
  lostReasonCode: d.lostReasonCode,
  lostNote: d.lostNote,
  closedAt: d.closedAt,
  customFields: d.customFields as Record<string, unknown>,
  lineItemCount,
});

const visible = (v: Viewer) => (v.seeAll ? undefined : eq(deals.ownerMemberId, v.membershipId));

async function lineCount(tx: Tx, dealId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(dealLineItems)
    .where(eq(dealLineItems.dealId, dealId));
  return r?.n ?? 0;
}

/** Maps rows to the contract. `detail` adds the lines and the history; lists leave them empty. */
async function toDeals(tx: Tx, rows: DealRow[], detail: boolean): Promise<Deal[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const contactRows = await tx
    .select({ id: contacts.id, name: contacts.displayName, companyId: contacts.companyId })
    .from(contacts)
    .where(inArray(contacts.id, [...new Set(rows.map((r) => r.contactId))]));
  const stageRows = await tx
    .select({ id: pipelineStages.id, name: pipelineStages.name })
    .from(pipelineStages)
    .where(inArray(pipelineStages.id, [...new Set(rows.map((r) => r.stageId))]));
  const labelMap = await labelIdsOf(tx, "deal", ids);
  const lines = detail
    ? await tx
        .select()
        .from(dealLineItems)
        .where(inArray(dealLineItems.dealId, ids))
        .orderBy(asc(dealLineItems.position))
    : [];
  const history = detail
    ? await tx
        .select()
        .from(dealStageChanges)
        .where(inArray(dealStageChanges.dealId, ids))
        .orderBy(asc(dealStageChanges.at), asc(dealStageChanges.id))
    : [];
  return rows.map(
    (d): Deal => ({
      id: d.id as Deal["id"],
      revision: d.revision,
      contactId: d.contactId as Deal["contactId"],
      contactName: contactRows.find((c) => c.id === d.contactId)?.name ?? null,
      companyId: (d.companyId ?? contactRows.find((c) => c.id === d.contactId)?.companyId ?? null) as Deal["companyId"],
      pipelineId: d.pipelineId as Deal["pipelineId"],
      stageId: d.stageId as Deal["stageId"],
      stageName: stageRows.find((s) => s.id === d.stageId)?.name ?? "",
      status: d.status as Deal["status"],
      title: d.title,
      value: d.valueMinor !== null && d.currency ? { amountMinor: d.valueMinor, currency: d.currency as never } : null,
      expectedCloseOn: d.expectedCloseOn,
      ownerMembershipId: d.ownerMemberId as Deal["ownerMembershipId"],
      nextStep: d.nextStep,
      nextStepDueAt: d.nextStepDueAt?.toISOString() ?? null,
      noNextStepReason: d.noNextStepReason,
      needsAttention: rules.needsAttention({
        status: d.status as DealState["status"],
        nextStep: d.nextStep,
        noNextStepReason: d.noNextStepReason,
      }),
      lostReasonCode: d.lostReasonCode,
      lostNote: d.lostNote,
      sourceThreadId: d.sourceThreadId as Deal["sourceThreadId"],
      labelIds: (labelMap.get(d.id) ?? []) as Deal["labelIds"],
      customFields: d.customFields as Record<string, Json>,
      lineItems: lines
        .filter((l) => l.dealId === d.id)
        .map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPriceMinor: l.unitPriceMinor,
          discountPercent: l.discountPercent,
          totalMinor: l.totalMinor,
        })),
      history: history
        .filter((h) => h.dealId === d.id)
        .map((h) => ({
          fromStage: h.fromStageName,
          toStage: h.toStageName,
          fromStatus: h.fromStatus as Deal["status"],
          toStatus: h.toStatus as Deal["status"],
          actorMembershipId: h.actorMemberId as Deal["ownerMembershipId"] | null,
          source: h.source,
          reason: h.reason,
          at: h.at.toISOString(),
        })),
      createdAt: d.createdAt.toISOString(),
      closedAt: d.closedAt?.toISOString() ?? null,
    }),
  );
}

export async function getDeal(tx: Tx, id: string, viewer: Viewer): Promise<Deal> {
  const [row] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.id, id), visible(viewer)));
  if (!row) throw new AppError("not_found");
  const [deal] = await toDeals(tx, [row], true);
  if (!deal) throw new AppError("not_found");
  return deal;
}

export async function defaultOwner(tx: Tx, contactOwner: string | null): Promise<string> {
  if (contactOwner) return contactOwner;
  const [m] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.role, "owner"))
    .orderBy(asc(memberships.createdAt))
    .limit(1);
  if (!m) throw new AppError("not_found", {}, { detail: "This workspace has no owner to assign the deal to." });
  return m.id;
}

async function addHistory(tx: Tx, dealId: string, h: HistoryDraft, actor: string | null): Promise<void> {
  await tx.insert(dealStageChanges).values({
    id: newId("dsc"),
    workspaceId: workspaceNow,
    dealId,
    fromStageName: h.fromStage,
    toStageName: h.toStage,
    fromStatus: h.fromStatus,
    toStatus: h.toStatus,
    actorMemberId: actor,
    source: h.source,
    reason: h.reason,
  });
}

export async function createDeal(
  tx: Tx,
  input: CreateDealRequest,
  actor: Actor,
  options: { canAssign: boolean } = { canAssign: true },
): Promise<Deal> {
  await ensureDefaults(tx);
  const title = rules.validateTitle(input.title);
  if (title === null) raise({ code: "deal_title_invalid" });
  const issue = moneyIssue(input.value);
  if (issue) raise({ code: `deal_${issue}` });
  const [contact] = await tx
    .select()
    .from(contacts)
    .where(and(eq(contacts.id, input.contactId), eq(contacts.status, "active")));
  if (!contact) throw new AppError("not_found", {}, { detail: "That contact does not exist." });
  const [pipeline] = input.pipelineId
    ? await tx.select().from(pipelines).where(eq(pipelines.id, input.pipelineId))
    : await tx
        .select()
        .from(pipelines)
        .where(and(eq(pipelines.isDefault, true), eq(pipelines.archived, false)));
  if (!pipeline || pipeline.archived) raise({ code: "pipeline_archived" });
  const [first] = await tx
    .select()
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.pipelineId, pipeline.id),
        eq(pipelineStages.kind, "open"),
        eq(pipelineStages.archived, false),
      ),
    )
    .orderBy(asc(pipelineStages.position))
    .limit(1);
  if (!first) raise({ code: "pipeline_stages_invalid" });
  const step = input.nextStep?.trim() || null;
  if ((step?.length ?? 0) > 300) raise({ code: "deal_next_step_too_long" });
  // Anyone may create for themselves; only a manager hands a new deal to someone else.
  const owner =
    input.ownerMembershipId && options.canAssign
      ? input.ownerMembershipId
      : (actor.membershipId ?? (await defaultOwner(tx, contact.ownerMemberId)));
  const id = newId("deal");
  await tx.insert(deals).values({
    id,
    workspaceId: workspaceNow,
    contactId: contact.id,
    companyId: contact.companyId,
    pipelineId: pipeline.id,
    stageId: first.id,
    title,
    valueMinor: input.value?.amountMinor ?? null,
    currency: input.value?.currency ?? null,
    expectedCloseOn: input.expectedCloseOn ?? null,
    ownerMemberId: owner,
    nextStep: step,
    nextStepDueAt: step && input.nextStepDueAt ? new Date(input.nextStepDueAt) : null,
    sourceThreadId: input.sourceThreadId ?? null,
    createdBy: actor.membershipId,
  });
  await addHistory(
    tx,
    id,
    { fromStage: null, toStage: first.name, fromStatus: "open", toStatus: "open", source: "created", reason: null },
    actor.membershipId,
  );
  const [row] = await tx.select().from(deals).where(eq(deals.id, id));
  if (!row) throw new Error("insert returned no row");
  return (await toDeals(tx, [row], true))[0] as Deal;
}

interface Loaded {
  row: DealRow;
  state: DealState;
  stage: StageRow;
}

async function load(tx: Tx, id: string, viewer: Viewer, expectedRevision: number | undefined): Promise<Loaded> {
  const [row] = await tx
    .select()
    .from(deals)
    .where(and(eq(deals.id, id), visible(viewer)))
    .for("update");
  if (!row) throw new AppError("not_found");
  if (expectedRevision !== undefined) {
    checkRevision(row.revision, expectedRevision, (await toDeals(tx, [row], true))[0]);
  }
  const [stage] = await tx.select().from(pipelineStages).where(eq(pipelineStages.id, row.stageId));
  if (!stage) throw new AppError("not_found");
  return { row, state: stateOf(row, await lineCount(tx, id)), stage };
}

const columnsOf = (c: Partial<DealState>): Partial<typeof deals.$inferInsert> => ({
  ...(c.status !== undefined ? { status: c.status } : {}),
  ...(c.stageId !== undefined ? { stageId: c.stageId } : {}),
  ...(c.title !== undefined ? { title: c.title } : {}),
  ...(c.valueMinor !== undefined ? { valueMinor: c.valueMinor } : {}),
  ...(c.currency !== undefined ? { currency: c.currency } : {}),
  ...(c.expectedCloseOn !== undefined ? { expectedCloseOn: c.expectedCloseOn } : {}),
  ...(c.nextStep !== undefined ? { nextStep: c.nextStep } : {}),
  ...(c.nextStepDueAt !== undefined ? { nextStepDueAt: c.nextStepDueAt } : {}),
  ...(c.noNextStepReason !== undefined ? { noNextStepReason: c.noNextStepReason } : {}),
  ...(c.lostReasonCode !== undefined ? { lostReasonCode: c.lostReasonCode } : {}),
  ...(c.lostNote !== undefined ? { lostNote: c.lostNote } : {}),
  ...(c.closedAt !== undefined ? { closedAt: c.closedAt } : {}),
});

async function commit(tx: Tx, loaded: Loaded, result: DealResult, actor: Actor, viewer: Viewer): Promise<Deal> {
  if (!result.ok) raise(result);
  await tx
    .update(deals)
    .set({ ...columnsOf(result.changes), revision: sql`${deals.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(deals.id, loaded.row.id));
  if (result.history) {
    await addHistory(
      tx,
      loaded.row.id,
      {
        ...result.history,
        source: result.history.source === "user" && actor.source === "agent" ? "agent" : result.history.source,
      },
      actor.membershipId,
    );
  }
  return getDeal(tx, loaded.row.id, { ...viewer, seeAll: true });
}

const stageOf = async (tx: Tx, id: string): Promise<StageRow> => {
  const [s] = await tx.select().from(pipelineStages).where(eq(pipelineStages.id, id));
  if (!s) throw new AppError("not_found", {}, { detail: "That stage does not exist." });
  return s;
};

const terminal = async (tx: Tx, pipelineId: string, kind: "won" | "lost"): Promise<StageRow> => {
  const [s] = await tx
    .select()
    .from(pipelineStages)
    .where(and(eq(pipelineStages.pipelineId, pipelineId), eq(pipelineStages.kind, kind)));
  if (!s) throw new Error(`the pipeline has no ${kind} stage`);
  return s;
};

export async function changeStage(
  tx: Tx,
  id: string,
  input: ChangeStageRequest,
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const target = await stageOf(tx, input.toStageId);
  const result = rules.changeStage(l.state, stageInfo(l.stage), stageInfo(target), {
    override: input.overrideRequirements,
    canOverride: actor.canOverride,
    reason: input.reason,
    source: actor.source,
  });
  return commit(tx, l, result, actor, viewer);
}

export async function winDeal(
  tx: Tx,
  id: string,
  input: { overrideRequirements: boolean; reason?: string | undefined },
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
  now: Date,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const won = await terminal(tx, l.row.pipelineId, "won");
  return commit(
    tx,
    l,
    rules.win(l.state, stageInfo(l.stage), stageInfo(won), now, {
      override: input.overrideRequirements,
      canOverride: actor.canOverride,
      reason: input.reason,
    }),
    actor,
    viewer,
  );
}

export async function loseDeal(
  tx: Tx,
  id: string,
  input: { lostReasonCode: string; note?: string | undefined },
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
  now: Date,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const lost = await terminal(tx, l.row.pipelineId, "lost");
  const [reason] = await tx
    .select({ active: lostReasons.active })
    .from(lostReasons)
    .where(eq(lostReasons.code, input.lostReasonCode));
  return commit(
    tx,
    l,
    rules.lose(l.state, stageInfo(l.stage), stageInfo(lost), now, {
      reasonCode: input.lostReasonCode,
      reasonIsActive: reason?.active === true,
      note: input.note,
    }),
    actor,
    viewer,
  );
}

export async function reopenDeal(
  tx: Tx,
  id: string,
  reason: string,
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const [first] = await tx
    .select()
    .from(pipelineStages)
    .where(
      and(
        eq(pipelineStages.pipelineId, l.row.pipelineId),
        eq(pipelineStages.kind, "open"),
        eq(pipelineStages.archived, false),
      ),
    )
    .orderBy(asc(pipelineStages.position))
    .limit(1);
  if (!first) raise({ code: "pipeline_stages_invalid" });
  return commit(tx, l, rules.reopen(l.state, stageInfo(l.stage), stageInfo(first), reason), actor, viewer);
}

export async function setNextStep(
  tx: Tx,
  id: string,
  input: {
    nextStep?: string | null | undefined;
    dueAt?: string | null | undefined;
    noNextStepReason?: string | null | undefined;
  },
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  return commit(
    tx,
    l,
    rules.setNextStep({
      nextStep: input.nextStep,
      dueAt: input.dueAt ? new Date(input.dueAt) : null,
      noNextStepReason: input.noNextStepReason,
    }),
    actor,
    viewer,
  );
}

export async function updateDealDetails(
  tx: Tx,
  id: string,
  input: UpdateDealDetailsRequest,
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  return commit(tx, l, rules.updateDetails(l.state, input), actor, viewer);
}

export async function assignDeal(
  tx: Tx,
  id: string,
  ownerMembershipId: string,
  expectedRevision: number,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const [m] = await tx.select({ id: memberships.id }).from(memberships).where(eq(memberships.id, ownerMembershipId));
  if (!m) throw new AppError("not_found", {}, { detail: "That member does not exist." });
  await tx
    .update(deals)
    .set({ ownerMemberId: ownerMembershipId, revision: sql`${deals.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(deals.id, id));
  void l;
  return getDeal(tx, id, { ...viewer, seeAll: true });
}

/** Replaces the lines and computes the value from them, in one currency; no lines clears the value. */
export async function setLineItems(
  tx: Tx,
  id: string,
  input: { currency: string; items: LineItemInput[] },
  expectedRevision: number,
  actor: Actor,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  const closed = rules.canSetLines(l.state);
  if (closed) raise({ code: closed });
  if (input.items.length > MAX_LINE_ITEMS) raise({ code: "deal_lines_too_many" });
  const computed = input.items.map((it, position) => ({
    ...it,
    position,
    total: lineTotal(it.quantity, it.unitPriceMinor, it.discountPercent),
  }));
  const sum = computed.reduce((a, c) => a + c.total, 0);
  const issue = moneyIssue({ amountMinor: sum, currency: input.currency });
  if (computed.length > 0 && issue) raise({ code: `deal_${issue}` });
  await tx.delete(dealLineItems).where(eq(dealLineItems.dealId, id));
  if (computed.length > 0) {
    await tx.insert(dealLineItems).values(
      computed.map((c) => ({
        id: newId("dli"),
        workspaceId: workspaceNow,
        dealId: id,
        position: c.position,
        description: c.description.trim(),
        quantity: c.quantity,
        unitPriceMinor: c.unitPriceMinor,
        discountPercent: c.discountPercent,
        totalMinor: c.total,
      })),
    );
  }
  await tx
    .update(deals)
    .set({
      valueMinor: computed.length ? sum : null,
      currency: computed.length ? input.currency : null,
      revision: sql`${deals.revision} + 1`,
      updatedAt: sql`now()`,
    })
    .where(eq(deals.id, id));
  void actor;
  return getDeal(tx, id, { ...viewer, seeAll: true });
}

export async function setDealAttributes(
  tx: Tx,
  id: string,
  input: SetDealAttributesRequest,
  expectedRevision: number,
  viewer: Viewer,
): Promise<Deal> {
  const l = await load(tx, id, viewer, expectedRevision);
  if (input.labelIds) await setRecordLabels(tx, "deal", id, input.labelIds);
  const custom = input.customFields
    ? await mergeCustomFields(tx, "deal", l.row.customFields as Record<string, Json>, input.customFields)
    : (l.row.customFields as Record<string, Json>);
  await tx
    .update(deals)
    .set({ customFields: custom, revision: sql`${deals.revision} + 1`, updatedAt: sql`now()` })
    .where(eq(deals.id, id));
  return getDeal(tx, id, { ...viewer, seeAll: true });
}

export async function addDealNote(
  tx: Tx,
  id: string,
  body: string,
  authorMembershipId: string | null,
  viewer: Viewer,
): Promise<{ id: string }> {
  const [row] = await tx
    .select({ id: deals.id })
    .from(deals)
    .where(and(eq(deals.id, id), visible(viewer)));
  if (!row) throw new AppError("not_found");
  const noteId = newId("dnt");
  await tx
    .insert(dealNotes)
    .values({ id: noteId, workspaceId: workspaceNow, dealId: id, authorMemberId: authorMembershipId, body });
  return { id: noteId };
}

export async function listDeals(
  tx: Tx,
  q: DealListQuery,
  viewer: Viewer,
  cursor?: { createdAt: Date; id: string },
): Promise<Deal[]> {
  const term = q.search ? contactSearchText({ displayName: q.search }) : undefined;
  const like = term ? `%${term.replace(/[\\%_]/g, "\\$&")}%` : undefined;
  const rows = await tx
    .select({ deal: deals })
    .from(deals)
    .innerJoin(contacts, eq(contacts.id, deals.contactId))
    .where(
      and(
        visible(viewer),
        q.pipelineId ? eq(deals.pipelineId, q.pipelineId) : undefined,
        q.status ? eq(deals.status, q.status) : undefined,
        q.contactId ? eq(deals.contactId, q.contactId) : undefined,
        q.ownerMembershipId ? eq(deals.ownerMemberId, q.ownerMembershipId) : undefined,
        q.needsAttention
          ? and(eq(deals.status, "open"), isNull(deals.nextStep), isNull(deals.noNextStepReason))
          : undefined,
        q.labelId
          ? sql`exists (select 1 from record_labels r where r.entity = 'deal' and r.record_id = ${deals.id} and r.label_id = ${q.labelId})`
          : undefined,
        like
          ? sql`(lower(${deals.title}) like ${like.toLowerCase()} or ${contacts.searchText} like ${like})`
          : undefined,
        cursor
          ? or(
              lt(deals.createdAt, cursor.createdAt),
              and(eq(deals.createdAt, cursor.createdAt), lt(deals.id, cursor.id)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(deals.createdAt), desc(deals.id))
    .limit(q.limit + 1);
  return toDeals(
    tx,
    rows.map((r) => r.deal),
    false,
  );
}

/**
 * The board's and home's figures, computed by the database over every deal the viewer may see (a
 * page of rows was both slow and wrong once a workspace had more deals than a page holds). Money is
 * never summed across currencies.
 */
export async function dealSummary(
  tx: Tx,
  q: { pipelineId?: string | undefined; labelId?: string | undefined },
  viewer: Viewer,
  now: Date,
): Promise<DealSummary> {
  const base = and(
    visible(viewer),
    q.pipelineId ? eq(deals.pipelineId, q.pipelineId) : undefined,
    q.labelId
      ? sql`exists (select 1 from record_labels r where r.entity = 'deal' and r.record_id = ${deals.id} and r.label_id = ${q.labelId})`
      : undefined,
  );
  const open = and(base, eq(deals.status, "open"));
  const [counts] = await tx
    .select({
      open: sql<number>`count(*)::int`,
      attention: sql<number>`count(*) filter (where ${deals.nextStep} is null and ${deals.noNextStepReason} is null)::int`,
    })
    .from(deals)
    .where(open);
  const totals = await tx
    .select({ currency: deals.currency, amount: sql<number>`sum(${deals.valueMinor})::bigint`.mapWith(Number) })
    .from(deals)
    .where(and(open, sql`${deals.valueMinor} is not null`))
    .groupBy(deals.currency);
  const byStage = await tx
    .select({ stageId: deals.stageId, n: sql<number>`count(*)::int` })
    .from(deals)
    .where(open)
    .groupBy(deals.stageId);
  const byStageMoney = await tx
    .select({
      stageId: deals.stageId,
      currency: deals.currency,
      amount: sql<number>`sum(${deals.valueMinor})::bigint`.mapWith(Number),
    })
    .from(deals)
    .where(and(open, sql`${deals.valueMinor} is not null`))
    .groupBy(deals.stageId, deals.currency);
  const won = await tx
    .select({ currency: deals.currency, closedAt: deals.closedAt, amount: deals.valueMinor })
    .from(deals)
    .where(
      and(
        base,
        eq(deals.status, "won"),
        sql`${deals.valueMinor} is not null and ${deals.closedAt} >= ${new Date(now.getTime() - 84 * 86_400_000)}`,
      ),
    );
  const weekMs = 7 * 86_400_000;
  const weeks = new Map<string, number>();
  const last30 = new Map<string, number>();
  for (const w of won) {
    const age = now.getTime() - (w.closedAt?.getTime() ?? 0);
    const cur = w.currency ?? "";
    const weeksAgo = Math.floor(age / weekMs);
    weeks.set(`${weeksAgo}|${cur}`, (weeks.get(`${weeksAgo}|${cur}`) ?? 0) + (w.amount ?? 0));
    if (age <= 30 * 86_400_000) last30.set(cur, (last30.get(cur) ?? 0) + (w.amount ?? 0));
  }
  return {
    open: counts?.open ?? 0,
    needsAttention: counts?.attention ?? 0,
    openTotals: totals.filter((t) => t.currency).map((t) => ({ currency: t.currency as never, amountMinor: t.amount })),
    openByStage: byStage.map((s) => ({ stageId: s.stageId as never, count: s.n })),
    openTotalsByStage: byStageMoney
      .filter((s) => s.currency)
      .map((s) => ({ stageId: s.stageId as never, currency: s.currency as never, amountMinor: s.amount })),
    wonByWeek: [...weeks].map(([k, amountMinor]) => {
      const [w, currency] = k.split("|");
      return { weeksAgo: Number(w), currency: currency as never, amountMinor };
    }),
    wonLast30Days: [...last30].map(([currency, amountMinor]) => ({ currency: currency as never, amountMinor })),
  };
}

/** A deal's story: stage moves, notes and tasks, newest first. */
export async function dealTimeline(tx: Tx, id: string, viewer: Viewer, limit = 50): Promise<TimelineItem[]> {
  const [row] = await tx
    .select({ id: deals.id })
    .from(deals)
    .where(and(eq(deals.id, id), visible(viewer)));
  if (!row) throw new AppError("not_found");
  const [changes, notes, taskRows] = await Promise.all([
    tx
      .select()
      .from(dealStageChanges)
      .where(eq(dealStageChanges.dealId, id))
      .orderBy(desc(dealStageChanges.at))
      .limit(limit),
    tx.select().from(dealNotes).where(eq(dealNotes.dealId, id)).orderBy(desc(dealNotes.createdAt)).limit(limit),
    tx.select().from(tasks).where(eq(tasks.dealId, id)).orderBy(desc(tasks.createdAt)).limit(limit),
  ]);
  const items: TimelineItem[] = [
    ...changes.map(
      (c): TimelineItem => ({
        kind: "stage",
        at: c.at.toISOString(),
        actorMembershipId: c.actorMemberId as TimelineItem["actorMembershipId"],
        text: c.fromStageName ? `${c.fromStageName} → ${c.toStageName}` : c.toStageName,
        detail: c.reason,
      }),
    ),
    ...notes.map(
      (n): TimelineItem => ({
        kind: "note",
        at: n.createdAt.toISOString(),
        actorMembershipId: n.authorMemberId as TimelineItem["actorMembershipId"],
        text: n.body,
        detail: null,
      }),
    ),
    ...taskRows.map(
      (t): TimelineItem => ({
        kind: "task",
        at: (t.completedAt ?? t.createdAt).toISOString(),
        actorMembershipId: (t.completedBy ?? t.createdBy) as TimelineItem["actorMembershipId"],
        text: t.title,
        detail: t.status === "open" ? null : t.status,
      }),
    ),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export async function dealsOfContactCount(tx: Tx, contactId: string): Promise<number> {
  const [r] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(deals)
    .where(and(eq(deals.contactId, contactId), eq(deals.status, "open")));
  return r?.n ?? 0;
}
