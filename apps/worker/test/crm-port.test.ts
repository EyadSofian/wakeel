import { randomBytes } from "node:crypto";
import { AppError, newId } from "@wakeel/contracts";
import { listPipelines } from "@wakeel/crm/store";
import { createBot, createDatabase, createWorkspace, type Database, type Keyring } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { createChannel, createContact, recordInbound } from "@wakeel/inbox/store";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { crmPort } from "../src/agent/crm-port";

/**
 * ADR-115 §5 against real Postgres: the agent's CRM port works only on the contact of the inbox
 * thread its conversation answers, attributes what it changes to the agent, repeats safely, and
 * cannot reach another contact's deals.
 */
let started: StartedTestDatabase;
let db: Database;
const ring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
const bare = async (text: string, values: unknown[] = []) =>
  // biome-ignore lint/suspicious/noExplicitAny: a test helper that reads arbitrary columns
  (await superuserQuery(started.urls, text, values)) as any[];
const signal = new AbortController().signal;
const now = () => new Date(Date.now() + 60_000);

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);
afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function setup(options: { saved: boolean; anonymous?: boolean } = { saved: true }) {
  const userId = newId("usr");
  await bare("insert into users (id, email, name) values ($1, $2, 'Owner')", [userId, `${userId}@example.test`]);
  const { workspace } = await createWorkspace(db, {
    name: "Crm",
    slug: `crm-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  const ws = workspace.id;
  const botId = (await db.withWorkspace(ws, (tx) => createBot(tx, { name: "Bot", slug: "bot", createdBy: userId }))).id;
  const channel = await db.withWorkspace(ws, (tx) =>
    createChannel(
      tx,
      ring,
      {
        kind: "web_chat",
        name: "Site",
        botId,
        settings: { origins: ["https://example.test"] },
        secrets: { signingKey: "k" },
      },
      "https://api.example.test",
    ),
  );
  const contact = options.saved
    ? await db.withWorkspace(ws, (tx) =>
        createContact(tx, { displayName: "مي أحمد", phone: "+20 101 234 5678", language: "ar", customFields: {} }),
      )
    : undefined;
  const first = await db.withWorkspace(ws, (tx) =>
    recordInbound(tx, {
      channelId: channel.id,
      from: { externalId: "visitor-1", name: "مي أحمد", ...(options.anonymous ? {} : { phone: "+201012345678" }) },
      message: { providerMessageId: "m1", kind: "text", body: "عايزة أحجز", sentAt: now() },
      now: now(),
    }),
  );
  const conversationId = newId("conv");
  const endUser = newId("eu");
  await bare("insert into end_users (id, workspace_id, bot_id, connection_id, external_id) values ($1,$2,$3,$4,'x')", [
    endUser,
    ws,
    botId,
    channel.bridgeConnectionId,
  ]);
  await bare(
    "insert into conversations (id, workspace_id, bot_id, connection_id, end_user_id, external_id, mode, state, state_bytes) values ($1,$2,$3,$4,$5,$6,'live','{}',2)",
    [conversationId, ws, botId, channel.bridgeConnectionId, endUser, first.threadId],
  );
  await bare("update inbox_threads set agent_conversation_id = $1 where id = $2", [conversationId, first.threadId]);
  const port = crmPort({ db, workspaceId: ws, botId, conversationId, now });
  return { ws, contact, port, conversationId, threadId: first.threadId, botId };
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

describe("the agent's CRM port", () => {
  test("creates a deal for the conversation's contact, once, attributed to the agent", async () => {
    const t = await setup();
    const a = (await t.port.createDeal({
      title: "دبلومة Revit",
      value: { amountMinor: 450_000, currency: "EGP" },
      nextStep: "إرسال العرض",
      signal,
    })) as Record<string, unknown>;
    expect(a).toMatchObject({ title: "دبلومة Revit", stage: "New", value: { amount: 4500, currency: "EGP" } });
    const again = (await t.port.createDeal({ title: "  دبلومة revit ", signal })) as Record<string, unknown>;
    expect(again).toMatchObject({ id: a["id"], existing: true });
    const rows = await bare("select contact_id, source_thread_id from deals where workspace_id = $1", [t.ws]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ contact_id: t.contact?.id, source_thread_id: t.threadId });
    const history = await bare("select source, actor_member_id from deal_stage_changes where workspace_id = $1", [
      t.ws,
    ]);
    expect(history[0]).toMatchObject({ source: "created", actor_member_id: null });
    const audit = await bare(
      "select action, actor_type, meta::text as meta from audit_log where workspace_id = $1 and action = 'deal.created'",
      [t.ws],
    );
    expect(audit[0]).toMatchObject({ actor_type: "system" });
    expect(audit[0]?.meta).toContain("agent");
  });

  test("lists, moves, sets the next step, notes and tasks on that contact's deal", async () => {
    const t = await setup();
    const deal = (await t.port.createDeal({ title: "Course", signal })) as { id: string };
    expect(await t.port.findDeals({ signal })).toMatchObject([{ id: deal.id, stage: "New" }]);
    expect(await t.port.moveStage({ dealId: deal.id, stage: "contacted", signal })).toMatchObject({
      stage: "Contacted",
    });
    expect(await t.port.moveStage({ dealId: deal.id, stage: "مؤهل", signal })).toMatchObject({ stage: "Qualified" });
    expect(await code(t.port.moveStage({ dealId: deal.id, stage: "Nowhere", signal }))).toBe("validation_failed");
    // A stage with a requirement is refused, and the agent cannot override it.
    expect(await code(t.port.moveStage({ dealId: deal.id, stage: "Proposal", signal }))).toBe(
      "deal_stage_requirements",
    );
    expect(
      await t.port.setNextStep({
        dealId: deal.id,
        nextStep: "Call on Sunday",
        dueAt: "2030-01-01T09:00:00.000Z",
        signal,
      }),
    ).toMatchObject({ nextStep: "Call on Sunday" });
    expect(await code(t.port.setNextStep({ dealId: deal.id, signal }))).toBe("deal_next_step_required");
    await t.port.addNote({ dealId: deal.id, body: "Asked for a group discount", signal });
    const note = await bare("select author_member_id from deal_notes where workspace_id = $1", [t.ws]);
    expect(note[0]?.author_member_id).toBeNull();
    const task = (await t.port.createTask({ title: "Call Mai", dealId: deal.id, type: "call", signal })) as {
      id: string;
      existing: boolean;
    };
    expect(task.existing).toBe(false);
    expect(await t.port.createTask({ title: "call mai", dealId: deal.id, signal })).toMatchObject({
      id: task.id,
      existing: true,
    });
    const row = await bare("select assignee_member_id, thread_id, contact_id from tasks where id = $1", [task.id]);
    expect(row[0]).toMatchObject({ thread_id: t.threadId, contact_id: t.contact?.id });
    expect(row[0]?.assignee_member_id).toMatch(/^mem_/);
  });

  test("another contact's deal is not found", async () => {
    const t = await setup();
    const other = await db.withWorkspace(t.ws, (tx) =>
      createContact(tx, { displayName: "Someone else", language: "en", customFields: {} }),
    );
    const theirs = await db.withWorkspace(t.ws, async (tx) => {
      const { createDeal } = await import("@wakeel/crm/store");
      await listPipelines(tx);
      return createDeal(
        tx,
        { title: "Not yours", contactId: other.id },
        { membershipId: null, canOverride: false, source: "agent" },
        { canAssign: false },
      );
    });
    expect(await code(t.port.moveStage({ dealId: theirs.id, stage: "Contacted", signal }))).toBe("not_found");
    expect(await code(t.port.addNote({ dealId: theirs.id, body: "hello there", signal }))).toBe("not_found");
    expect(await code(t.port.createTask({ title: "x", dealId: theirs.id, signal }))).toBe("not_found");
    expect(await t.port.findDeals({ signal })).toEqual([]);
  });

  test("a customer the channel knows by number gets a contact, and a deal can be made for them", async () => {
    const t = await setup({ saved: false });
    await t.port.createDeal({ title: "Course", signal });
    expect(
      await bare("select c.phone_e164 from deals d join contacts c on c.id = d.contact_id where d.workspace_id = $1", [
        t.ws,
      ]),
    ).toEqual([{ phone_e164: "+201012345678" }]);
  });

  test("for an anonymous visitor every call says there is no contact and writes nothing", async () => {
    const t = await setup({ saved: false, anonymous: true });
    // The channel gives neither a number nor an address, so no contact is made (ADR-134).
    expect(await code(t.port.findDeals({ signal }))).toBe("not_found");
    expect(await code(t.port.createDeal({ title: "x", signal }))).toBe("not_found");
    expect(await bare("select count(*)::int as n from deals where workspace_id = $1", [t.ws])).toEqual([{ n: 0 }]);
  });

  test("a conversation outside the inbox has no record to work on", async () => {
    const t = await setup();
    const port = crmPort({ db, workspaceId: t.ws, botId: t.botId, conversationId: newId("conv"), now });
    expect(await code(port.findDeals({ signal }))).toBe("not_found");
  });
});
