import { randomBytes } from "node:crypto";
import { AgencyClientSummary, AgencySummary } from "@wakeel/contracts";
import { grantEntitlement } from "@wakeel/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-085 §2.4: agencies above workspaces. The security properties tested here: an agency's staff
 * reach a client only through a membership the agency provisioned; revoking takes it away; another
 * agency, a client's own users and strangers see nothing they were not given.
 */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

const slug = (p: string) => `${p}-${randomBytes(4).toString("hex")}`;

async function me(b: Browser) {
  const s = (await b.get("/v1/auth/session")).json();
  return { id: s.user.id as string, email: s.user.email as string };
}

/** A workspace on the Agency plan and its agency. */
async function agencyOf(owner: Browser, plan: "agency" | "starter" = "agency") {
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Agency home", slug: slug("home") })).json()
    .id as string;
  const { id: userId } = await me(owner);
  await stack.db.withWorkspace(ws, (tx) =>
    grantEntitlement(tx, { planKey: plan, planVersion: 1, reason: "agency API test", grantedBy: userId }),
  );
  const res = await owner.send("POST", `/v1/workspaces/${ws}/agency`, { name: "Nile Digital" });
  return { ws, res };
}

test("only a workspace on the Agency plan can open an agency", async () => {
  const owner = await signUp(stack.app);
  const { res } = await agencyOf(owner, "starter");
  expect(res.statusCode).toBe(403);
  expect(res.json().code).toBe("plan_limit_reached");
});

test("an agency creates client workspaces up to its plan's ten, and its owner owns them", async () => {
  const owner = await signUp(stack.app);
  const { res } = await agencyOf(owner);
  expect(res.statusCode, res.body).toBe(201);
  const agency = AgencySummary.parse(res.json());
  expect(agency).toMatchObject({ role: "owner", status: "active" });
  // Opening the agency is recorded in the home workspace's audit log.
  const log = (await owner.get(`/v1/workspaces/${agency.homeWorkspaceId}/audit-log`)).json().data;
  expect(log.map((e: { action: string }) => e.action)).toContain("agency.created");
  for (let i = 0; i < 10; i++) {
    const c = await owner.send("POST", `/v1/agencies/${agency.id}/clients`, {
      clientName: `Client ${i}`,
      slug: slug(`c${i}`),
    });
    expect(c.statusCode, c.body).toBe(201);
  }
  const eleventh = await owner.send("POST", `/v1/agencies/${agency.id}/clients`, {
    clientName: "One too many",
    slug: slug("c11"),
  });
  expect(eleventh.statusCode).toBe(403);
  expect(eleventh.json()).toMatchObject({ code: "plan_limit_reached", title: "Your plan allows 10 client workspaces" });
  const clients = (await owner.get(`/v1/agencies/${agency.id}/clients`)).json().data;
  expect(clients).toHaveLength(10);
  // The owner can open each client workspace as an ordinary owner member.
  const first = AgencyClientSummary.parse(clients[0]);
  expect((await owner.get(`/v1/workspaces/${first.workspaceId}`)).statusCode).toBe(200);
});

test("a developer reaches a client only after access is granted, and loses it when revoked", async () => {
  const owner = await signUp(stack.app);
  const dev = await signUp(stack.app);
  const { res } = await agencyOf(owner);
  const agency = AgencySummary.parse(res.json());
  const clientA = (
    await owner.send("POST", `/v1/agencies/${agency.id}/clients`, { clientName: "A", slug: slug("a") })
  ).json().workspaceId as string;
  const clientB = (
    await owner.send("POST", `/v1/agencies/${agency.id}/clients`, { clientName: "B", slug: slug("b") })
  ).json().workspaceId as string;

  const added = await owner.send("POST", `/v1/agencies/${agency.id}/members`, {
    email: (await me(dev)).email,
    role: "developer",
  });
  expect(added.statusCode, added.body).toBe(201);
  const memberId = added.json().id as string;

  // A member of the agency, but of no client yet.
  expect((await dev.get(`/v1/agencies/${agency.id}`)).statusCode).toBe(200);
  expect((await dev.get(`/v1/agencies/${agency.id}/clients`)).json().data).toEqual([]);
  expect((await dev.get(`/v1/workspaces/${clientA}`)).statusCode).toBe(404);
  // A developer cannot manage members or create clients.
  expect((await dev.get(`/v1/agencies/${agency.id}/members`)).statusCode).toBe(403);
  expect(
    (await dev.send("POST", `/v1/agencies/${agency.id}/clients`, { clientName: "X", slug: slug("x") })).statusCode,
  ).toBe(403);

  const grant = await owner.send("PUT", `/v1/agencies/${agency.id}/clients/${clientA}/access`, {
    memberId,
    role: "builder",
  });
  expect(grant.statusCode, grant.body).toBe(204);
  expect((await dev.get(`/v1/workspaces/${clientA}`)).statusCode).toBe(200);
  expect((await dev.get(`/v1/workspaces/${clientB}`)).statusCode).toBe(404);
  const visible = (await dev.get(`/v1/agencies/${agency.id}/clients`)).json().data;
  expect(visible.map((c: { workspaceId: string }) => c.workspaceId)).toEqual([clientA]);

  const revoke = await owner.send("DELETE", `/v1/agencies/${agency.id}/clients/${clientA}/access/${memberId}`);
  expect(revoke.statusCode).toBe(204);
  expect((await dev.get(`/v1/workspaces/${clientA}`)).statusCode).toBe(404);

  // Removing the member from the agency removes every provisioned membership.
  await owner.send("PUT", `/v1/agencies/${agency.id}/clients/${clientB}/access`, { memberId, role: "viewer" });
  expect((await dev.get(`/v1/workspaces/${clientB}`)).statusCode).toBe(200);
  expect((await owner.send("DELETE", `/v1/agencies/${agency.id}/members/${memberId}`)).statusCode).toBe(204);
  expect((await dev.get(`/v1/workspaces/${clientB}`)).statusCode).toBe(404);
  expect((await dev.get(`/v1/agencies/${agency.id}`)).statusCode).toBe(404);
});

test("another agency, a client's own user and a stranger see none of an agency", async () => {
  const ownerOne = await signUp(stack.app);
  const ownerTwo = await signUp(stack.app);
  const stranger = await signUp(stack.app);
  const one = AgencySummary.parse((await agencyOf(ownerOne)).res.json());
  const two = AgencySummary.parse((await agencyOf(ownerTwo)).res.json());
  const clientOfOne = (
    await ownerOne.send("POST", `/v1/agencies/${one.id}/clients`, { clientName: "Shop", slug: slug("shop") })
  ).json().workspaceId as string;

  // Agency two cannot read agency one, its clients, or grant itself access to them.
  expect((await ownerTwo.get(`/v1/agencies/${one.id}`)).statusCode).toBe(404);
  expect((await ownerTwo.get(`/v1/agencies/${one.id}/clients`)).statusCode).toBe(404);
  expect((await ownerTwo.get(`/v1/workspaces/${clientOfOne}`)).statusCode).toBe(404);
  const twoMembers = (await ownerTwo.get(`/v1/agencies/${two.id}/members`)).json().data;
  const crossGrant = await ownerTwo.send("PUT", `/v1/agencies/${two.id}/clients/${clientOfOne}/access`, {
    memberId: twoMembers[0].id,
    role: "admin",
  });
  expect(crossGrant.statusCode).toBe(404);
  expect((await ownerTwo.get(`/v1/workspaces/${clientOfOne}`)).statusCode).toBe(404);

  // A client's own user, invited the ordinary way, is a member of that workspace only.
  const clientUser = await signUp(stack.app);
  const invite = await ownerOne.send("POST", `/v1/workspaces/${clientOfOne}/invitations`, {
    email: (await me(clientUser)).email,
    role: "viewer",
  });
  expect(invite.statusCode, invite.body).toBe(201);
  expect((await clientUser.get(`/v1/agencies/${one.id}`)).statusCode).toBe(404);
  expect((await clientUser.get("/v1/agencies")).json().data).toEqual([]);

  expect((await stranger.get(`/v1/agencies/${one.id}`)).statusCode).toBe(404);
  expect((await stranger.get(`/v1/agencies/${one.id}/clients`)).statusCode).toBe(404);
});
