import { randomBytes } from "node:crypto";
import { AppError, newId, type Pipeline } from "@wakeel/contracts";
import { createDatabase, createWorkspace, type Database } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createContact } from "@wakeel/inbox/store";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import * as crm from "../src/store/index";

/**
 * The CRM store against real Postgres (CLAUDE.md §7): defaults made once, the deal life cycle with
 * its history, pipeline edits that move open deals, tasks and reminders that fire once, and that no
 * table is visible across workspaces.
 */
let started: StartedTestDatabase;
let db: Database;
const bare = async (text: string, values: unknown[] = []) =>
  // biome-ignore lint/suspicious/noExplicitAny: a test helper that reads arbitrary columns
  (await superuserQuery(started.urls, text, values)) as any[];
const now = new Date("2026-12-17T10:00:00Z");
const at = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);
afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function tenant() {
  const userId = newId("usr");
  await bare("insert into users (id, email, name) values ($1, $2, 'CRM')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "CRM",
    slug: `crm-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const owner = (await bare("select id from memberships where workspace_id = $1", [ws]))[0].id as string;
  const contact = await db.withWorkspace(ws, (tx) =>
    createContact(tx, { displayName: "مي أحمد", language: "ar", customFields: {} }),
  );
  const viewer = { membershipId: owner, seeAll: true };
  const actor = { membershipId: owner, canOverride: false, source: "user" as const };
  return {
    ws,
    owner,
    contact,
    viewer,
    actor,
    run: <T>(fn: (tx: Parameters<Parameters<Database["withWorkspace"]>[1]>[0]) => Promise<T>) =>
      db.withWorkspace(ws, fn),
  };
}

const code = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppError) return e.code;
    throw e;
  }
  return null;
};

describe("defaults", () => {
  test("the first pipeline and lost reasons exist once, even when asked for at the same time", async () => {
    const t = await tenant();
    await Promise.all([t.run(crm.listPipelines), t.run(crm.listPipelines), t.run(crm.listLostReasons)]);
    const pipelines = await t.run(crm.listPipelines);
    expect(pipelines).toHaveLength(1);
    expect(pipelines[0]).toMatchObject({ name: "Sales", isDefault: true });
    expect(pipelines[0]?.stages.map((s) => [s.name, s.kind])).toEqual([
      ["New", "open"],
      ["Contacted", "open"],
      ["Qualified", "open"],
      ["Proposal", "open"],
      ["Negotiation", "open"],
      ["Won", "won"],
      ["Lost", "lost"],
    ]);
    expect(await t.run(crm.listLostReasons)).toHaveLength(7);
  });
});

describe("deals", () => {
  test("a deal moves through stages, is won, and keeps its history", async () => {
    const t = await tenant();
    const S = await stages(t);
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "  كورس  ", contactId: t.contact.id }, t.actor));
    expect(deal).toMatchObject({ title: "كورس", status: "open", stageName: "New", needsAttention: true });
    const moved = await t.run((tx) =>
      crm.changeStage(
        tx,
        deal.id,
        { toStageId: S("Contacted"), overrideRequirements: false },
        deal.revision,
        t.actor,
        t.viewer,
      ),
    );
    expect(moved.stageName).toBe("Contacted");
    expect(
      await code(
        t.run((tx) =>
          crm.changeStage(
            tx,
            deal.id,
            { toStageId: S("Qualified"), overrideRequirements: false },
            deal.revision,
            t.actor,
            t.viewer,
          ),
        ),
      ),
    ).toBe("revision_conflict");
    expect(
      await code(
        t.run((tx) =>
          crm.winDeal(tx, deal.id, { overrideRequirements: false }, moved.revision, t.actor, t.viewer, now),
        ),
      ),
    ).toBe("deal_won_requirements");
    const priced = await t.run((tx) =>
      crm.updateDealDetails(
        tx,
        deal.id,
        { title: "كورس", value: { amountMinor: 250_000, currency: "EGP" } },
        moved.revision,
        t.actor,
        t.viewer,
      ),
    );
    const won = await t.run((tx) =>
      crm.winDeal(tx, deal.id, { overrideRequirements: false }, priced.revision, t.actor, t.viewer, now),
    );
    expect(won).toMatchObject({ status: "won", stageName: "Won" });
    expect(won.history.map((h) => [h.fromStage, h.toStage, h.source])).toEqual([
      [null, "New", "created"],
      ["New", "Contacted", "user"],
      ["Contacted", "Won", "user"],
    ]);
    expect(
      await code(
        t.run((tx) =>
          crm.changeStage(
            tx,
            deal.id,
            { toStageId: S("New"), overrideRequirements: false },
            won.revision,
            t.actor,
            t.viewer,
          ),
        ),
      ),
    ).toBe("deal_not_open");
  });

  test("a stage requirement blocks, and only a manager with a reason may override", async () => {
    const t = await tenant();
    const S = await stages(t);
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "Deal", contactId: t.contact.id }, t.actor));
    const proposal = S("Proposal");
    const blocked = await code(
      t.run((tx) =>
        crm.changeStage(
          tx,
          deal.id,
          { toStageId: proposal, overrideRequirements: false },
          deal.revision,
          t.actor,
          t.viewer,
        ),
      ),
    );
    expect(blocked).toBe("deal_stage_requirements");
    const manager = { ...t.actor, canOverride: true };
    const moved = await t.run((tx) =>
      crm.changeStage(
        tx,
        deal.id,
        { toStageId: proposal, overrideRequirements: true, reason: "Verbal yes" },
        deal.revision,
        manager,
        t.viewer,
      ),
    );
    expect(moved.history.at(-1)).toMatchObject({ source: "manager_override", reason: "Verbal yes" });
  });

  test("lines own the value; losing needs a reason; a lost deal reopens with one", async () => {
    const t = await tenant();
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "Lines", contactId: t.contact.id }, t.actor));
    const withLines = await t.run((tx) =>
      crm.setLineItems(
        tx,
        deal.id,
        {
          currency: "USD",
          items: [
            { description: "Seat", quantity: 3, unitPriceMinor: 10_000, discountPercent: 10 },
            { description: "Setup", quantity: 1, unitPriceMinor: 5_000, discountPercent: 0 },
          ],
        },
        deal.revision,
        t.actor,
        t.viewer,
      ),
    );
    expect(withLines.value).toEqual({ amountMinor: 32_000, currency: "USD" });
    expect(
      await code(
        t.run((tx) =>
          crm.updateDealDetails(
            tx,
            deal.id,
            { title: "Lines", value: { amountMinor: 1, currency: "USD" } },
            withLines.revision,
            t.actor,
            t.viewer,
          ),
        ),
      ),
    ).toBe("deal_value_from_lines");
    expect(
      await code(
        t.run((tx) =>
          crm.loseDeal(tx, deal.id, { lostReasonCode: "nope" }, withLines.revision, t.actor, t.viewer, now),
        ),
      ),
    ).toBe("deal_lost_reason_invalid");
    const lost = await t.run((tx) =>
      crm.loseDeal(
        tx,
        deal.id,
        { lostReasonCode: "price", note: "too dear" },
        withLines.revision,
        t.actor,
        t.viewer,
        now,
      ),
    );
    expect(lost).toMatchObject({ status: "lost", lostReasonCode: "price" });
    const reopened = await t.run((tx) =>
      crm.reopenDeal(tx, deal.id, "They came back", lost.revision, t.actor, t.viewer),
    );
    expect(reopened).toMatchObject({ status: "open", stageName: "New", lostReasonCode: null });
    expect(reopened.history.at(-1)?.source).toBe("reopen");
  });

  test("next step, notes and the summary", async () => {
    const t = await tenant();
    const a = await t.run((tx) =>
      crm.createDeal(
        tx,
        { title: "A", contactId: t.contact.id, value: { amountMinor: 1_000, currency: "USD" } },
        t.actor,
      ),
    );
    const b = await t.run((tx) =>
      crm.createDeal(
        tx,
        { title: "B", contactId: t.contact.id, value: { amountMinor: 2_000, currency: "EGP" } },
        t.actor,
      ),
    );
    const planned = await t.run((tx) =>
      crm.setNextStep(tx, a.id, { nextStep: "Call Sunday" }, a.revision, t.actor, t.viewer),
    );
    expect(planned.needsAttention).toBe(false);
    await t.run((tx) => crm.addDealNote(tx, a.id, "Asked for a discount", t.owner, t.viewer));
    const timeline = await t.run((tx) => crm.dealTimeline(tx, a.id, t.viewer));
    expect(timeline.map((i) => i.kind).sort()).toEqual(["note", "stage"]);
    const summary = await t.run((tx) => crm.dealSummary(tx, {}, t.viewer, now));
    expect(summary).toMatchObject({ open: 2, needsAttention: 1 });
    expect(summary.openTotals.sort((x, y) => x.currency.localeCompare(y.currency))).toEqual([
      { currency: "EGP", amountMinor: 2_000 },
      { currency: "USD", amountMinor: 1_000 },
    ]);
    const attention = await t.run((tx) => crm.listDeals(tx, { needsAttention: true, limit: 20 } as never, t.viewer));
    expect(attention.map((d) => d.id)).toEqual([b.id]);
  });

  test("a member without see-all only reaches their own deals", async () => {
    const t = await tenant();
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "Mine", contactId: t.contact.id }, t.actor));
    const stranger = { membershipId: newId("mem"), seeAll: false };
    expect(await code(t.run((tx) => crm.getDeal(tx, deal.id, stranger)))).toBe("not_found");
    expect(await t.run((tx) => crm.listDeals(tx, { limit: 20 } as never, stranger))).toHaveLength(0);
  });
});

describe("pipelines", () => {
  test("removing a stage moves its open deals and writes it to their history", async () => {
    const t = await tenant();
    const [pipeline] = await t.run(crm.listPipelines);
    if (!pipeline) throw new Error("no pipeline");
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "Stuck", contactId: t.contact.id }, t.actor));
    const open = pipeline.stages.filter((s) => s.kind === "open");
    const keep = open.filter((s) => s.name !== "New");
    const edits = keep.map((s) => ({ id: s.id, name: s.name, requirements: [...s.requirements] }));
    const without = await code(
      t.run((tx) =>
        crm.updatePipeline(tx, pipeline.id, { name: "Sales", stages: edits, retire: [] }, pipeline.revision, t.owner),
      ),
    );
    expect(without).toBe("pipeline_stage_has_deals");
    const target = keep[0];
    const newStage = open.find((s) => s.name === "New");
    if (!target || !newStage) throw new Error("stages");
    const updated = await t.run((tx) =>
      crm.updatePipeline(
        tx,
        pipeline.id,
        { name: "Sales", stages: edits, retire: [{ stageId: newStage.id, moveOpenDealsTo: target.id }] },
        pipeline.revision,
        t.owner,
      ),
    );
    expect(updated.stages.find((s) => s.id === newStage.id)?.archived).toBe(true);
    const after = await t.run((tx) => crm.getDeal(tx, deal.id, t.viewer));
    expect(after.stageName).toBe("Contacted");
    expect(after.history.at(-1)).toMatchObject({ source: "pipeline_edit", fromStage: "New", toStage: "Contacted" });
  });

  test("a new pipeline, the default switch and archiving", async () => {
    const t = await tenant();
    const [first] = await t.run(crm.listPipelines);
    const second = await t.run((tx) =>
      crm.createPipeline(tx, {
        name: "Renewals",
        stages: [
          { name: "Due", requirements: [] },
          { name: "Talking", requirements: ["next_step"] },
        ],
      }),
    );
    expect(second.stages.map((s) => s.kind)).toEqual(["open", "open", "won", "lost"]);
    expect(await code(t.run((tx) => crm.archivePipeline(tx, first?.id ?? "", first?.revision ?? 0)))).toBe(
      "pipeline_default_cannot_archive",
    );
    await t.run((tx) => crm.setDefaultPipeline(tx, second.id));
    await t.run((tx) => crm.archivePipeline(tx, first?.id ?? "", first?.revision ?? 0));
    expect((await t.run(crm.listPipelines)).map((p) => p.name)).toEqual(["Renewals"]);
  });
});

describe("tasks", () => {
  const viewerOf = (t: Awaited<ReturnType<typeof tenant>>, manage = true) => ({ membershipId: t.owner, manage });

  test("a task is created, completed, reopened and cancelled by the rules", async () => {
    const t = await tenant();
    const task = await t.run((tx) =>
      crm.createTask(
        tx,
        {
          title: "Call Mai",
          type: "call",
          priority: "high",
          dueAt: at(5).toISOString(),
          remindAt: at(2).toISOString(),
        } as never,
        { membershipId: t.owner, manage: true },
        now,
      ),
    );
    expect(task).toMatchObject({ status: "open", assigneeMembershipId: t.owner, overdue: false });
    const done = await t.run((tx) => crm.completeTask(tx, task.id, "Booked", task.revision, viewerOf(t), at(1)));
    expect(done).toMatchObject({ status: "done", outcome: "Booked" });
    expect(await code(t.run((tx) => crm.completeTask(tx, task.id, undefined, done.revision, viewerOf(t), at(1))))).toBe(
      "task_already_done",
    );
    const again = await t.run((tx) => crm.reopenTask(tx, task.id, done.revision, viewerOf(t), at(1)));
    expect(again.status).toBe("open");
    expect(
      (await t.run((tx) => crm.cancelTask(tx, task.id, "no need", again.revision, viewerOf(t), at(1)))).status,
    ).toBe("cancelled");
  });

  test("a reminder fires once and moving it re-arms it", async () => {
    const t = await tenant();
    const task = await t.run((tx) =>
      crm.createTask(
        tx,
        {
          title: "Remind",
          type: "follow_up",
          priority: "normal",
          dueAt: at(5).toISOString(),
          remindAt: at(2).toISOString(),
        } as never,
        { membershipId: t.owner, manage: true },
        now,
      ),
    );
    expect(await t.run((tx) => crm.fireReminder(tx, task.id, at(1)))).toBeNull();
    expect((await t.run((tx) => crm.fireReminder(tx, task.id, at(3))))?.reminderFiredAt).not.toBeNull();
    expect(await t.run((tx) => crm.fireReminder(tx, task.id, at(4)))).toBeNull();
    const moved = await t.run((tx) =>
      crm.updateTask(
        tx,
        task.id,
        {
          title: "Remind",
          type: "follow_up",
          priority: "normal",
          dueAt: at(9).toISOString(),
          remindAt: at(6).toISOString(),
        },
        1,
        viewerOf(t),
        at(4),
      ),
    );
    expect(moved.reminderFiredAt).toBeNull();
    expect((await t.run((tx) => crm.fireReminder(tx, task.id, at(7))))?.id).toBe(task.id);
  });

  test("a member without manage sees only their own tasks, and cannot reassign", async () => {
    const t = await tenant();
    const task = await t.run((tx) =>
      crm.createTask(
        tx,
        { title: "Mine", type: "other", priority: "low" } as never,
        { membershipId: t.owner, manage: true },
        now,
      ),
    );
    const other = { membershipId: newId("mem"), manage: false };
    expect(await code(t.run((tx) => crm.getTask(tx, task.id, other, now)))).toBe("not_found");
    expect(await code(t.run((tx) => crm.reassignTask(tx, task.id, t.owner, 0, other, now)))).toBe("forbidden");
    const summary = await t.run((tx) => crm.taskSummary(tx, viewerOf(t), now, at(14)));
    expect(summary).toMatchObject({ open: 1, overdue: 0 });
  });

  test("the reminders lookup lists only due, unfired, open tasks and returns ids only", async () => {
    const t = await tenant();
    // The lookup uses the database clock, so this one test uses the real one.
    const real = new Date();
    const hour = 3_600_000;
    const due = await t.run((tx) =>
      crm.createTask(
        tx,
        {
          title: "Due",
          type: "other",
          priority: "low",
          dueAt: new Date(real.getTime() + hour).toISOString(),
          remindAt: new Date(real.getTime() - 60_000).toISOString(),
        } as never,
        { membershipId: t.owner, manage: true },
        real,
      ),
    );
    const later = await t.run((tx) =>
      crm.createTask(
        tx,
        {
          title: "Later",
          type: "other",
          priority: "low",
          dueAt: new Date(real.getTime() + 3 * hour).toISOString(),
          remindAt: new Date(real.getTime() + 2 * hour).toISOString(),
        } as never,
        { membershipId: t.owner, manage: true },
        real,
      ),
    );
    const rows = await bare("select * from lookup.task_reminders_due(1000)");
    const mine = rows.filter((r) => r.workspace_id === t.ws).map((r) => r.task_id);
    expect(mine).toEqual([due.id]);
    expect(mine).not.toContain(later.id);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(["task_id", "workspace_id"]);
    await t.run((tx) => crm.fireReminder(tx, due.id, new Date()));
    expect(
      (await bare("select * from lookup.task_reminders_due(1000)")).filter((r) => r.workspace_id === t.ws),
    ).toHaveLength(0);
  });
});

describe("records", () => {
  test("labels, custom fields and companies", async () => {
    const t = await tenant();
    const label = await t.run((tx) =>
      crm.createLabel(tx, { name: "VIP", colour: "success", appliesTo: "both" } as never),
    );
    expect(
      await code(t.run((tx) => crm.createLabel(tx, { name: "vip", colour: "success", appliesTo: "both" } as never))),
    ).toBe("label_name_taken");
    await t.run((tx) =>
      crm.createCustomField(tx, {
        entity: "deal",
        key: "seats",
        label: "Seats",
        type: "number",
        options: [],
        required: false,
      } as never),
    );
    const deal = await t.run((tx) => crm.createDeal(tx, { title: "Attr", contactId: t.contact.id }, t.actor));
    const tagged = await t.run((tx) =>
      crm.setDealAttributes(
        tx,
        deal.id,
        { labelIds: [label.id], customFields: { seats: 12 } },
        deal.revision,
        t.viewer,
      ),
    );
    expect(tagged).toMatchObject({ labelIds: [label.id], customFields: { seats: 12 } });
    expect(
      await code(
        t.run((tx) =>
          crm.setDealAttributes(tx, deal.id, { customFields: { seats: "many" } }, tagged.revision, t.viewer),
        ),
      ),
    ).toBe("custom_field_invalid");
    expect(
      await code(
        t.run((tx) => crm.setDealAttributes(tx, deal.id, { customFields: { ghost: 1 } }, tagged.revision, t.viewer)),
      ),
    ).toBe("custom_field_invalid");
    const company = await t.run((tx) => crm.createCompany(tx, { name: "شركة النور", domain: "noor.example" } as never));
    expect((await t.run((tx) => crm.listCompanies(tx, { search: "النور", limit: 10 }))).map((c) => c.id)).toEqual([
      company.id,
    ]);
  });
});

describe("two workspaces", () => {
  test("nothing crosses between them", async () => {
    const a = await tenant();
    const b = await tenant();
    const deal = await a.run((tx) => crm.createDeal(tx, { title: "A's", contactId: a.contact.id }, a.actor));
    const task = await a.run((tx) =>
      crm.createTask(
        tx,
        { title: "A's", type: "other", priority: "low" } as never,
        { membershipId: a.owner, manage: true },
        now,
      ),
    );
    await a.run((tx) => crm.createLabel(tx, { name: "Only A", colour: "info", appliesTo: "both" } as never));
    await b.run(crm.listPipelines);
    expect(await code(b.run((tx) => crm.getDeal(tx, deal.id, { ...b.viewer })))).toBe("not_found");
    expect(await code(b.run((tx) => crm.getTask(tx, task.id, { membershipId: b.owner, manage: true }, now)))).toBe(
      "not_found",
    );
    expect(await b.run((tx) => crm.listLabels(tx))).toHaveLength(0);
    expect((await a.run(crm.listPipelines))[0]?.id).not.toBe((await b.run(crm.listPipelines))[0]?.id);
    // A deal in A cannot be created for B's contact: the contact is not found inside A.
    expect(await code(a.run((tx) => crm.createDeal(tx, { title: "x", contactId: b.contact.id }, a.actor)))).toBe(
      "not_found",
    );
  });
});

/** Stage ids by name for the workspace's default pipeline. */
async function stages(
  t: Awaited<ReturnType<typeof tenant>>,
): Promise<(name: string) => Pipeline["stages"][number]["id"]> {
  const [pipeline] = await t.run(crm.listPipelines);
  return (name) => {
    const found = pipeline?.stages.find((st) => st.name === name);
    if (!found) throw new Error(`no stage called ${name}`);
    return found.id;
  };
}
