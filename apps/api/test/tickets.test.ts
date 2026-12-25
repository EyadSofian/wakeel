import { randomBytes } from "node:crypto";
import { TicketDetail, TicketPage } from "@wakeel/contracts";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/** ADR-139: who may do what with tickets, ETag and If-Match, paging, and an audit log without text. */
let stack: Stack;
beforeAll(async () => {
  stack = await startStack({ inbox: true });
}, 180_000);
afterAll(() => stack?.stop());

async function team() {
  const owner = await signUp(stack.app);
  const slug = `t-${randomBytes(4).toString("hex")}`;
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Desk", slug })).json().id as string;
  const join = async (role: "agent" | "viewer"): Promise<Browser> => {
    const member = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: member.email, role });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await member.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    return member;
  };
  const base = `/v1/workspaces/${ws}`;
  const members = (await owner.get(`${base}/members`)).json().data as { id: string; role: string }[];
  return { owner, ws, agent: await join("agent"), viewer: await join("viewer"), base, ownerId: members[0]?.id };
}

test("a ticket is opened, changed under its revision, solved and reopened", async () => {
  const t = await team();
  const url = `${t.base}/tickets`;
  const made = await t.agent.send("POST", url, { subject: "  الشحنة ناقصة  ", priority: "high" });
  expect(made.statusCode, made.body).toBe(201);
  const ticket = TicketDetail.parse(made.json());
  expect(ticket).toMatchObject({ number: 1, subject: "الشحنة ناقصة", origin: "member", status: "open" });
  const one = `${url}/${ticket.id}`;

  const patch = (rev: string, body: unknown) => t.agent.send("PATCH", one, body, { "if-match": rev });
  const changed = await patch(made.headers["etag"] as string, { priority: "urgent", status: "waiting" });
  expect(changed.statusCode, changed.body).toBe(200);
  expect(changed.json()).toMatchObject({ priority: "urgent", status: "waiting" });
  expect((await patch(made.headers["etag"] as string, { priority: "low" })).json().code).toBe("revision_conflict");
  expect((await patch(changed.headers["etag"] as string, { status: "solved" })).statusCode).toBe(400);

  const released = await t.owner.send("POST", `${one}/assign`, { membershipId: null });
  expect(released.json()).toMatchObject({ assigneeMembershipId: null, status: "waiting" });

  const solved = await t.agent.send("POST", `${one}/solve`, { solution: "أُرسل البديل" });
  expect(solved.json()).toMatchObject({ status: "solved", solution: "أُرسل البديل" });
  expect((await t.agent.send("POST", `${one}/solve`, {})).json().code).toBe("ticket_solved");
  expect((await t.agent.get(`${url}?view=solved`)).json().data).toHaveLength(1);
  expect((await t.agent.send("POST", `${one}/reopen`, {})).json()).toMatchObject({ status: "open", solution: null });
  expect((await t.agent.send("POST", `${one}/reopen`, {})).json().code).toBe("ticket_not_solved");

  const log = await superuserQuery(
    stack.pg.urls,
    "select action, meta from audit_log where workspace_id = $1 and action like 'ticket.%' order by at",
    [t.ws],
  );
  expect(log.map((r) => r["action"])).toEqual([
    "ticket.created",
    "ticket.updated",
    "ticket.assigned",
    "ticket.solved",
    "ticket.reopened",
  ]);
  expect(JSON.stringify(log)).not.toMatch(/الشحنة|البديل/);
});

test("a viewer reads only, staff may not give tickets away, and Studio-only members see none", async () => {
  const t = await team();
  const url = `${t.base}/tickets`;
  expect((await t.viewer.send("POST", url, { subject: "x" })).statusCode).toBe(403);
  const { id } = (await t.agent.send("POST", url, { subject: "x" })).json();
  expect((await t.viewer.get(url)).json().data).toEqual([]);
  expect((await t.agent.send("POST", `${url}/${id}/assign`, { membershipId: t.ownerId })).statusCode).toBe(403);
  const given = await t.owner.send("POST", `${url}/${id}/assign`, { membershipId: t.ownerId });
  expect(given.json().assigneeMembershipId).toBe(t.ownerId);
  expect((await t.agent.get(`${url}/${id}`)).statusCode).toBe(404);

  await superuserQuery(
    stack.pg.urls,
    "update memberships set access = 'studio' where workspace_id = $1 and role = 'agent'",
    [t.ws],
  );
  expect((await t.agent.get(url)).statusCode).toBe(403);
});

test("pages follow each other without a gap, and another workspace's ticket is not found", async () => {
  const [a, b] = [await team(), await team()];
  for (let i = 0; i < 5; i++) await a.owner.send("POST", `${a.base}/tickets`, { subject: `n${i}` });
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const page: TicketPage = TicketPage.parse(
      (await a.owner.get(`${a.base}/tickets?limit=2${cursor ? `&cursor=${cursor}` : ""}`)).json(),
    );
    seen.push(...page.data.map((x) => x.number));
    cursor = page.nextCursor;
  } while (cursor);
  expect(seen).toEqual([5, 4, 3, 2, 1]);
  expect((await a.owner.get(`${a.base}/tickets/counts`)).json()).toEqual({
    unsolved: 5,
    mine: 5,
    unassigned: 0,
    waiting: 0,
  });
  const theirs = (await a.owner.get(`${a.base}/tickets?limit=1`)).json().data[0].id;
  expect((await b.owner.get(`${b.base}/tickets/${theirs}`)).statusCode).toBe(404);
  expect((await a.owner.get(`${a.base}/tickets?cursor=bm9wZQ`)).statusCode).toBe(400);
});
