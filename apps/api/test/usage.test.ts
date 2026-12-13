import { randomBytes } from "node:crypto";
import { UsageOverview } from "@wakeel/contracts";
import { insertUsageEvent } from "@wakeel/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-099 §6: a workspace reads its own usage, live apart from test traffic, through
 * `withWorkspace` (RLS). Only owners and admins (`usage.read`).
 */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack();
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `u-${randomBytes(4).toString("hex")}`;

async function workspaceWithUsage(owner: Browser) {
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Usage", slug: slug() })).json().id as string;
  const botId = (await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "متجر", slug: slug() })).json()
    .id as string;
  await stack.db.withWorkspace(ws, async (tx) => {
    const base = { costMicroUsd: 0, botId, detail: {} };
    await insertUsageEvent(tx, { ...base, kind: "conversation", unit: "conversations", quantity: 1, mode: "live" });
    await insertUsageEvent(tx, { ...base, kind: "llm_tokens", unit: "tokens", quantity: 1200, mode: "live" });
    await insertUsageEvent(tx, { ...base, kind: "llm_tokens", unit: "tokens", quantity: 800, mode: "emulator" });
    await insertUsageEvent(tx, { ...base, kind: "llm_tokens", unit: "tokens", quantity: 300, mode: "eval" });
  });
  return { ws, botId };
}

describe("workspace usage (ADR-099 §6)", () => {
  test("returns every day of the range with live and test traffic apart, and each agent's live share", async () => {
    const owner = await signUp(stack.app);
    const { ws, botId } = await workspaceWithUsage(owner);
    const res = await owner.get(`/v1/workspaces/${ws}/usage?days=7`);
    expect(res.statusCode, res.body).toBe(200);
    const usage = UsageOverview.parse(res.json());
    expect(usage.days).toHaveLength(7);
    const today = usage.days.at(-1);
    expect(today?.day).toBe(usage.until);
    expect(today?.live).toMatchObject({ conversations: 1, llmTokens: 1200 });
    // Emulator and eval traffic is test traffic, never counted as live (CLAUDE.md §9).
    expect(today?.test).toMatchObject({ conversations: 0, llmTokens: 1100 });
    expect(usage.days.slice(0, -1).every((d) => d.live.llmTokens === 0)).toBe(true);
    expect(usage.agents).toEqual([{ botId, conversations: 1, llmTokens: 1200 }]);
  });

  test("accepts 7, 30 or 90 days only", async () => {
    const owner = await signUp(stack.app);
    const { ws } = await workspaceWithUsage(owner);
    expect((await owner.get(`/v1/workspaces/${ws}/usage?days=30`)).json().days).toHaveLength(30);
    expect((await owner.get(`/v1/workspaces/${ws}/usage?days=365`)).statusCode).toBe(400);
  });

  test("a builder cannot read usage; another workspace's member does not see it exists", async () => {
    const owner = await signUp(stack.app);
    const { ws } = await workspaceWithUsage(owner);
    const builder = await signUp(stack.app);
    const inv = await owner.send("POST", `/v1/workspaces/${ws}/invitations`, { email: builder.email, role: "builder" });
    const token = new URL(inv.json().acceptUrl).pathname.split("/").pop();
    expect((await builder.send("POST", "/v1/invitations/accept", { token })).statusCode).toBe(200);
    expect((await builder.get(`/v1/workspaces/${ws}/usage?days=7`)).statusCode).toBe(403);
    const stranger = await signUp(stack.app);
    expect((await stranger.get(`/v1/workspaces/${ws}/usage?days=7`)).statusCode).toBe(404);
  });

  test("two tenants: each reads only its own usage", async () => {
    const a = await signUp(stack.app);
    const b = await signUp(stack.app);
    const wa = await workspaceWithUsage(a);
    const wb = (await b.send("POST", "/v1/workspaces", { name: "Empty", slug: slug() })).json().id as string;
    const usage = UsageOverview.parse((await b.get(`/v1/workspaces/${wb}/usage?days=7`)).json());
    expect(usage.days.every((d) => d.live.llmTokens === 0 && d.test.llmTokens === 0)).toBe(true);
    expect(usage.agents).toEqual([]);
    expect(UsageOverview.parse((await a.get(`/v1/workspaces/${wa.ws}/usage?days=7`)).json()).agents).toHaveLength(1);
  });
});
