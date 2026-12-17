import { randomBytes } from "node:crypto";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-115: the CRM routes. Who may do what (owner, agent, viewer), ETag/If-Match on deals, the
 * stage requirement refusal with a usable message, and audit entries without text.
 */
let stack: Stack;
beforeAll(async () => {
  stack = await startStack({ inbox: true });
});
afterAll(async () => {
  await stack?.stop();
});

const slug = () => `c-${randomBytes(4).toString("hex")}`;
const su = (q: string, params: unknown[] = []) => superuserQuery(stack.pg.urls, q, params);

async function team() {
  const owner = await signUp(stack.app);
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "CRM", slug: slug() })).json().id as string;
  const join = async (role: "agent" | "viewer"): Promise<Browser> => {
    const member = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: member.email, role });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await member.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    return member;
  };
  const base = `/v1/workspaces/${ws}`;
  const contact = (await owner.send("POST", `${base}/contacts`, { displayName: "مي أحمد" })).json().id as string;
  return { owner, ws, agent: await join("agent"), viewer: await join("viewer"), base, contact };
}
const ifMatch = (rev: number) => ({ "if-match": `"${rev}"` });

describe("pipelines and settings", () => {
  test("the first read makes the Sales pipeline; only an owner or admin configures", async () => {
    const t = await team();
    const list = (await t.agent.get(`${t.base}/pipelines`)).json();
    expect(list.data).toHaveLength(1);
    expect(list.data[0].stages.map((s: { name: string }) => s.name)).toEqual([
      "New",
      "Contacted",
      "Qualified",
      "Proposal",
      "Negotiation",
      "Won",
      "Lost",
    ]);
    const body = { name: "Renewals", stages: [{ name: "Due", requirements: [] }] };
    expect((await t.agent.send("POST", `${t.base}/pipelines`, body)).statusCode).toBe(403);
    expect((await t.viewer.send("POST", `${t.base}/pipelines`, body)).statusCode).toBe(403);
    const made = await t.owner.send("POST", `${t.base}/pipelines`, body);
    expect(made.statusCode, made.body).toBe(201);
    expect(made.headers["etag"]).toBe('"0"');
    const reasons = (await t.viewer.get(`${t.base}/lost-reasons`)).json();
    expect(reasons.data).toHaveLength(7);
    expect(
      (await t.agent.send("POST", `${t.base}/labels`, { name: "VIP", colour: "success", appliesTo: "both" }))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await t.agent.send("POST", `${t.base}/custom-fields`, {
          entity: "deal",
          key: "seats",
          label: "Seats",
          type: "number",
        })
      ).statusCode,
    ).toBe(403);
  });
});

describe("deals", () => {
  test("an agent works a deal end to end with If-Match, and the audit holds no text", async () => {
    const t = await team();
    const pipeline = (await t.agent.get(`${t.base}/pipelines`)).json().data[0];
    const stage = (name: string) => pipeline.stages.find((s: { name: string }) => s.name === name).id as string;
    const created = await t.agent.send("POST", `${t.base}/deals`, { title: "كورس سري canary", contactId: t.contact });
    expect(created.statusCode, created.body).toBe(201);
    const deal = created.json();
    expect(
      await (await t.viewer.send("POST", `${t.base}/deals`, { title: "x", contactId: t.contact })).statusCode,
    ).toBe(403);

    const noHeader = await t.agent.send("POST", `${t.base}/deals/${deal.id}/stage`, { toStageId: stage("Contacted") });
    expect(noHeader.statusCode).toBe(400);
    const moved = await t.agent.send(
      "POST",
      `${t.base}/deals/${deal.id}/stage`,
      { toStageId: stage("Contacted") },
      ifMatch(deal.revision),
    );
    expect(moved.statusCode, moved.body).toBe(200);
    const stale = await t.agent.send(
      "POST",
      `${t.base}/deals/${deal.id}/stage`,
      { toStageId: stage("Qualified") },
      ifMatch(deal.revision),
    );
    expect(stale.statusCode).toBe(409);

    const blocked = await t.agent.send(
      "POST",
      `${t.base}/deals/${deal.id}/stage`,
      { toStageId: stage("Proposal") },
      ifMatch(moved.json().revision),
    );
    expect(blocked.statusCode).toBe(409);
    expect(blocked.body).toContain("value");
    const override = await t.agent.send(
      "POST",
      `${t.base}/deals/${deal.id}/stage`,
      { toStageId: stage("Proposal"), overrideRequirements: true, reason: "Verbal yes" },
      ifMatch(moved.json().revision),
    );
    expect(override.statusCode).toBe(403);
    const ok = await t.owner.send(
      "POST",
      `${t.base}/deals/${deal.id}/stage`,
      { toStageId: stage("Proposal"), overrideRequirements: true, reason: "Verbal yes" },
      ifMatch(moved.json().revision),
    );
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().history.at(-1).source).toBe("manager_override");

    const summary = (await t.viewer.get(`${t.base}/deals/summary`)).json();
    expect(summary).toMatchObject({ open: 1, needsAttention: 1 });
    const timeline = (await t.viewer.get(`${t.base}/deals/${deal.id}/timeline`)).json();
    expect(timeline.data.length).toBeGreaterThanOrEqual(3);

    const audit = (await su("select action, meta::text as meta from audit_log where workspace_id = $1 order by at", [
      t.ws,
    ])) as { action: string; meta: string }[];
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["deal.created", "deal.stage_changed"]));
    expect(JSON.stringify(audit)).not.toContain("canary");
    expect(JSON.stringify(audit)).not.toContain("Verbal yes");
  });

  test("lose with a reason, then reopen", async () => {
    const t = await team();
    const deal = (await t.owner.send("POST", `${t.base}/deals`, { title: "Lose me", contactId: t.contact })).json();
    const bad = await t.owner.send(
      "POST",
      `${t.base}/deals/${deal.id}/lose`,
      { lostReasonCode: "made_up" },
      ifMatch(deal.revision),
    );
    expect(bad.statusCode).toBe(400);
    const lost = await t.owner.send(
      "POST",
      `${t.base}/deals/${deal.id}/lose`,
      { lostReasonCode: "price" },
      ifMatch(deal.revision),
    );
    expect(lost.json()).toMatchObject({ status: "lost", lostReasonCode: "price" });
    const reopened = await t.owner.send(
      "POST",
      `${t.base}/deals/${deal.id}/reopen`,
      { reason: "Came back" },
      ifMatch(lost.json().revision),
    );
    expect(reopened.json()).toMatchObject({ status: "open" });
  });
});

describe("tasks", () => {
  test("an agent sees only their own tasks; an owner sees and reassigns all", async () => {
    const t = await team();
    const me = await t.agent.send("POST", `${t.base}/tasks`, {
      title: "Call Mai",
      dueAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(me.statusCode, me.body).toBe(201);
    const task = me.json();
    expect((await t.owner.get(`${t.base}/tasks/${task.id}`)).statusCode).toBe(200);
    expect((await t.owner.get(`${t.base}/tasks?scope=all`)).json().data.map((x: { id: string }) => x.id)).toContain(
      task.id,
    );
    expect((await t.agent.get(`${t.base}/tasks?scope=all`)).json().data.map((x: { id: string }) => x.id)).toContain(
      task.id,
    );
    const theirs = (await t.owner.send("POST", `${t.base}/tasks`, { title: "Owner's" })).json();
    expect((await t.agent.get(`${t.base}/tasks/${theirs.id}`)).statusCode).toBe(404);
    expect(
      (
        await t.agent.send(
          "POST",
          `${t.base}/tasks/${task.id}/reassign`,
          { assigneeMembershipId: theirs.assigneeMembershipId },
          ifMatch(task.revision),
        )
      ).statusCode,
    ).toBe(403);
    const done = await t.agent.send("POST", `${t.base}/tasks/${task.id}/complete`, { outcome: "Booked" });
    expect(done.json()).toMatchObject({ status: "done" });
    const summary = (await t.agent.get(`${t.base}/tasks/summary`)).json();
    expect(summary).toMatchObject({ open: 0, doneLast7Days: 1 });
  });
});
