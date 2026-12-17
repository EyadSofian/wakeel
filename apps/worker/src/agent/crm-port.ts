import type { CrmPort } from "@wakeel/agents";
import { AppError, type Json } from "@wakeel/contracts";
import {
  addDealNote,
  changeStage,
  contactOfConversation,
  createDeal,
  createTask,
  defaultOwner,
  getDeal,
  getPipeline,
  listDeals,
  listTasks,
  setNextStep,
} from "@wakeel/crm/store";
import type { Database, Tx } from "@wakeel/db";
import { audit } from "@wakeel/telemetry";

/**
 * The agent's hands in the CRM (ADR-115 §7). Every call runs in the conversation's workspace, for
 * the contact of the inbox thread this conversation answers. The model never names a contact, a deal
 * that is not that contact's is `not_found`, and the agent cannot win or lose a deal, override a
 * stage's requirements, or reassign anything. What it changes is attributed to the agent.
 */
export function crmPort(opts: {
  db: Database;
  workspaceId: string;
  botId: string;
  conversationId: string;
  now: () => Date;
}): CrmPort {
  const { db, workspaceId } = opts;
  const actor = { membershipId: null, canOverride: false, source: "agent" as const };
  const viewer = { membershipId: "", seeAll: true };
  const audited = { type: "system" as const };
  const meta = { source: "agent", botId: opts.botId };

  /** The thread and the saved contact behind this conversation, or a refusal that says why. */
  const bound = async (tx: Tx) => {
    const found = await contactOfConversation(tx, opts.conversationId);
    if (!found.threadId)
      throw new AppError(
        "not_found",
        {},
        { detail: "This conversation is not in the inbox, so there is no customer record to work on." },
      );
    if (!found.contact)
      throw new AppError(
        "not_found",
        {},
        {
          detail:
            "This customer is not saved as a contact yet, so there is no record to work on. Tell the team through a handoff instead.",
        },
      );
    return { threadId: found.threadId, contact: found.contact };
  };
  const ownDeal = async (tx: Tx, contactId: string, dealId: string) => {
    const deal = await getDeal(tx, dealId, viewer);
    if (deal.contactId !== contactId) throw new AppError("not_found");
    return deal;
  };
  const major = (d: { value: { amountMinor: number; currency: string } | null }) =>
    d.value
      ? {
          amount: d.value.amountMinor / 10 ** (["KWD", "BHD", "OMR"].includes(d.value.currency) ? 3 : 2),
          currency: d.value.currency,
        }
      : null;
  const brief = (d: Awaited<ReturnType<typeof getDeal>>): Json => ({
    id: d.id,
    title: d.title,
    stage: d.stageName,
    status: d.status,
    value: major(d),
    nextStep: d.nextStep,
    noNextStepReason: d.noNextStepReason,
  });

  return {
    findDeals: () =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact } = await bound(tx);
        const rows = await listDeals(tx, { contactId: contact.id, status: "open", limit: 20 } as never, viewer);
        return rows.slice(0, 20).map(brief);
      }),

    createDeal: (input) =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact, threadId } = await bound(tx);
        // A repeated call (a retried step, or the model asking twice) finds the deal it made.
        const existing = (
          await listDeals(tx, { contactId: contact.id, status: "open", limit: 50 } as never, viewer)
        ).find((d) => d.title.trim().toLowerCase() === input.title.trim().toLowerCase());
        if (existing) return { ...(brief(existing) as Record<string, Json>), existing: true };
        const deal = await createDeal(
          tx,
          {
            title: input.title,
            contactId: contact.id as never,
            sourceThreadId: threadId as never,
            ...(input.value
              ? { value: { amountMinor: input.value.amountMinor, currency: input.value.currency as never } }
              : {}),
            ...(input.nextStep ? { nextStep: input.nextStep } : {}),
          },
          actor,
          { canAssign: false },
        );
        await audit(tx, audited, {
          action: "deal.created",
          target: { type: "deal", id: deal.id },
          meta: { ...meta, stage: deal.stageName },
        });
        return brief(deal);
      }),

    moveStage: (input) =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact } = await bound(tx);
        const deal = await ownDeal(tx, contact.id, input.dealId);
        const pipeline = await getPipeline(tx, deal.pipelineId);
        const open = pipeline.stages.filter((s) => s.kind === "open" && !s.archived);
        const wanted = input.stage.trim().toLowerCase();
        const target = open.find((s) => s.name.toLowerCase() === wanted || s.nameAr?.toLowerCase() === wanted);
        if (!target) {
          throw new AppError(
            "validation_failed",
            {},
            {
              detail: `There is no stage called “${input.stage}”. The stages are: ${open.map((s) => s.name).join(", ")}.`,
            },
          );
        }
        const moved = await changeStage(
          tx,
          deal.id,
          { toStageId: target.id, overrideRequirements: false },
          deal.revision,
          actor,
          viewer,
        );
        await audit(tx, audited, {
          action: "deal.stage_changed",
          target: { type: "deal", id: deal.id },
          meta: { ...meta, stage: moved.stageName },
        });
        return brief(moved);
      }),

    setNextStep: (input) =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact } = await bound(tx);
        const deal = await ownDeal(tx, contact.id, input.dealId);
        const updated = await setNextStep(
          tx,
          deal.id,
          {
            ...(input.nextStep ? { nextStep: input.nextStep } : {}),
            ...(input.dueAt ? { dueAt: input.dueAt } : {}),
            ...(input.noNextStepReason ? { noNextStepReason: input.noNextStepReason } : {}),
          },
          deal.revision,
          actor,
          viewer,
        );
        await audit(tx, audited, { action: "deal.updated", target: { type: "deal", id: deal.id }, meta });
        return brief(updated);
      }),

    addNote: (input) =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact } = await bound(tx);
        const deal = await ownDeal(tx, contact.id, input.dealId);
        await addDealNote(tx, deal.id, input.body, null, viewer);
        return { ok: true };
      }),

    createTask: (input) =>
      db.withWorkspace(workspaceId, async (tx) => {
        const { contact, threadId } = await bound(tx);
        const deal = input.dealId ? await ownDeal(tx, contact.id, input.dealId) : undefined;
        // The same open task for the same customer is the same task.
        const open = await listTasks(
          tx,
          {
            scope: "all",
            status: "open",
            limit: 100,
            includeDone: false,
            contactId: contact.id,
            tzOffsetMinutes: 0,
          } as never,
          { membershipId: "", manage: true },
          opts.now(),
          opts.now(),
        );
        const same = open.find(
          (t) => t.title.trim().toLowerCase() === input.title.trim().toLowerCase() && t.dealId === (deal?.id ?? null),
        );
        if (same) return { id: same.id, existing: true };
        const assignee = deal?.ownerMembershipId ?? contact.ownerMemberId ?? (await defaultOwner(tx, null));
        const task = await createTask(
          tx,
          {
            title: input.title,
            type: (input.type ?? "follow_up") as never,
            priority: "normal",
            ...(input.dueAt ? { dueAt: input.dueAt } : {}),
            ...(deal ? { dealId: deal.id as never } : {}),
            contactId: contact.id as never,
            threadId: threadId as never,
          },
          { membershipId: null, manage: false },
          opts.now(),
          assignee,
        );
        await audit(tx, audited, { action: "task.created", target: { type: "task", id: task.id }, meta });
        return { id: task.id, existing: false };
      }),
  };
}
