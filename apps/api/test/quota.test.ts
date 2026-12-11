import { randomBytes } from "node:crypto";
import { QuotaStatus } from "@wakeel/contracts";
import { grantEntitlement } from "@wakeel/db";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/** ADR-085 §2.3: plan limits checked by the API before anything is created. */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack({});
});

afterAll(async () => {
  await stack?.stop();
});

async function workspaceOn(owner: Browser, plan?: "starter" | "agency") {
  const res = await owner.send("POST", "/v1/workspaces", {
    name: "Quota",
    slug: `q-${randomBytes(4).toString("hex")}`,
  });
  expect(res.statusCode, res.body).toBe(201);
  const ws = res.json().id as string;
  if (plan) {
    const userId = (await owner.get("/v1/auth/session")).json().user.id as string;
    await stack.db.withWorkspace(ws, (tx) =>
      grantEntitlement(tx, { planKey: plan, planVersion: 1, reason: "quota API test", grantedBy: userId }),
    );
  }
  return ws;
}

const newBot = (owner: Browser, ws: string, i: number) =>
  owner.send("POST", `/v1/workspaces/${ws}/bots`, {
    name: `Bot ${i}`,
    slug: `bot-${i}-${randomBytes(2).toString("hex")}`,
  });

test("Starter creates five agents and refuses the sixth with the plan's reason; nothing is charged", async () => {
  const owner = await signUp(stack.app);
  const ws = await workspaceOn(owner, "starter");
  for (let i = 0; i < 5; i++) expect((await newBot(owner, ws, i)).statusCode).toBe(201);
  const sixth = await newBot(owner, ws, 6);
  expect(sixth.statusCode).toBe(403);
  expect(sixth.json()).toMatchObject({ code: "plan_limit_reached", title: "Your plan allows 5 agents" });
  const quota = QuotaStatus.parse((await owner.get(`/v1/workspaces/${ws}/quota`)).json());
  expect(quota).toMatchObject({ planKey: "starter", enforced: true, used: { agents: 5 } });
  expect(quota.limits?.agents).toBe(5);
});

test("a workspace on no catalogued plan keeps working as before", async () => {
  const owner = await signUp(stack.app);
  const ws = await workspaceOn(owner);
  for (let i = 0; i < 7; i++) expect((await newBot(owner, ws, i)).statusCode).toBe(201);
  const quota = QuotaStatus.parse((await owner.get(`/v1/workspaces/${ws}/quota`)).json());
  expect(quota).toMatchObject({ enforced: false, limits: null, used: { agents: 7 } });
});

test("an upload larger than the storage left is refused before any byte is sent", async () => {
  const owner = await signUp(stack.app);
  const ws = await workspaceOn(owner, "starter");
  const bot = (await newBot(owner, ws, 1)).json().id as string;
  const announce = (size: number) =>
    owner.send("POST", `/v1/workspaces/${ws}/files`, {
      name: "catalogue.pdf",
      mime: "application/pdf",
      size,
      purpose: "kb_source",
      botId: bot,
    });
  // 2 GB on Starter: forty-one 50 MB files fit, the forty-second does not.
  for (let i = 0; i < 40; i++) expect((await announce(50 * 1024 * 1024)).statusCode).toBe(201);
  expect((await announce(48 * 1024 * 1024)).statusCode).toBe(201);
  const over = await announce(50 * 1024 * 1024);
  expect(over.statusCode).toBe(403);
  expect(over.json().code).toBe("plan_limit_reached");
});

test("another workspace's member cannot read a workspace's quota", async () => {
  const owner = await signUp(stack.app);
  const stranger = await signUp(stack.app);
  const ws = await workspaceOn(owner, "starter");
  expect((await stranger.get(`/v1/workspaces/${ws}/quota`)).statusCode).toBe(404);
});
