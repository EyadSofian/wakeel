import { randomBytes } from "node:crypto";
import { fakeModel } from "@langchain/core/testing";
import { AgentSpec } from "@wakeel/contracts";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-098 §1: an agent's versions can be read, rolled back and restored. The version routes were
 * written for workflow bots and parsed every version as a workflow definition; an agent's version
 * is its spec, stored as is.
 */
let stack: Stack;

beforeAll(async () => {
  const noSearch = async () => {
    throw new Error("no embedding model in this test");
  };
  stack = await startStack({
    bridge: true,
    agents: { llm: { chatModel: async () => fakeModel() as never, embed: noSearch, rerank: noSearch } },
  });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `v-${randomBytes(4).toString("hex")}`;

async function agentOf(owner: Browser) {
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Versions", slug: slug() })).json().id as string;
  const res = await owner.send("POST", `/v1/workspaces/${ws}/agents`, {
    name: "مساعد المبيعات",
    description: "بوت يرد على عملاء أكاديمية هندسية عن الكورسات والأسعار والمواعيد",
  });
  expect(res.statusCode, res.body).toBe(201);
  const botId = res.json().botId as string;
  return {
    ws,
    botId,
    agent: `/v1/workspaces/${ws}/bots/${botId}/agent`,
    versions: `/v1/workspaces/${ws}/bots/${botId}/versions`,
  };
}

async function saveDraft(owner: Browser, url: string, change: (spec: AgentSpec) => AgentSpec) {
  const current = (await owner.get(url)).json();
  const res = await stack.app.inject({
    method: "PUT",
    url,
    headers: {
      cookie: owner.cookie,
      origin: "https://studio.wakeel.test",
      "x-csrf-token": owner.csrf,
      "if-match": `"${current.rev}"`,
    },
    payload: { spec: change(AgentSpec.parse(current.spec)) },
  });
  expect(res.statusCode, res.body).toBe(200);
}

/** Publishes v1 with one greeting and v2 with another, so the two differ. */
async function twoVersions(owner: Browser) {
  const a = await agentOf(owner);
  await saveDraft(owner, a.agent, (s) => ({ ...s, greeting: "أهلاً، أنا النسخة الأولى" }));
  const v1 = (await owner.send("POST", `${a.agent}/publish`, { label: "First", notes: "أول نسخة" })).json();
  await saveDraft(owner, a.agent, (s) => ({ ...s, greeting: "Hello from version two" }));
  const v2 = (await owner.send("POST", `${a.agent}/publish`, { label: "Second" })).json();
  return { ...a, v1, v2 };
}

describe("agent versions (ADR-098 §1)", () => {
  test("lists an agent's versions and reads one as its spec", async () => {
    const owner = await signUp(stack.app);
    const a = await twoVersions(owner);

    const list = await owner.get(a.versions);
    expect(list.statusCode, list.body).toBe(200);
    expect(
      list.json().data.map((v: { number: number; live: boolean; label: string }) => [v.number, v.live, v.label]),
    ).toEqual([
      [2, true, "Second"],
      [1, false, "First"],
    ]);

    const one = await owner.get(`${a.versions}/${a.v1.id}`);
    expect(one.statusCode, one.body).toBe(200);
    expect(one.json()).toMatchObject({ number: 1, notes: "أول نسخة", live: false });
    expect(AgentSpec.parse(one.json().definition).greeting).toBe("أهلاً، أنا النسخة الأولى");
  });

  test("rolls back by moving the live pointer only, and audits it", async () => {
    const owner = await signUp(stack.app);
    const a = await twoVersions(owner);
    const draftBefore = (await owner.get(a.agent)).json();

    const rolled = await owner.send("POST", `${a.versions}/${a.v1.id}/rollback`, {});
    expect(rolled.statusCode, rolled.body).toBe(200);
    expect(rolled.json()).toMatchObject({ id: a.v1.id, number: 1, live: true });

    expect((await owner.get(a.agent)).json()).toMatchObject({ publishedVersionId: a.v1.id, rev: draftBefore.rev });
    const live = (await owner.get(a.versions)).json().data.find((v: { live: boolean }) => v.live);
    expect(live.id).toBe(a.v1.id);

    const log = (await owner.get(`/v1/workspaces/${a.ws}/audit-log?limit=5`)).json().data;
    expect(log[0]).toMatchObject({ action: "bot.rolled_back", meta: { from: a.v2.id, to: a.v1.id, number: 1 } });
  });

  test("restores a version's spec as the next draft revision", async () => {
    const owner = await signUp(stack.app);
    const a = await twoVersions(owner);
    const before = (await owner.get(a.agent)).json();

    const restored = await owner.send("POST", `${a.versions}/${a.v1.id}/restore`, {});
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json()).toEqual({ removedWorkflows: [], rev: before.rev + 1 });

    const after = (await owner.get(a.agent)).json();
    expect(after.rev).toBe(before.rev + 1);
    expect(after.spec.greeting).toBe("أهلاً، أنا النسخة الأولى");
    // The live version is untouched: restoring changes the draft only.
    expect(after.publishedVersionId).toBe(a.v2.id);

    const log = (await owner.get(`/v1/workspaces/${a.ws}/audit-log?limit=5`)).json().data;
    expect(log[0]).toMatchObject({ action: "bot.restored", meta: { versionId: a.v1.id, number: 1 } });
  });

  test("an unknown version is not found", async () => {
    const owner = await signUp(stack.app);
    const a = await twoVersions(owner);
    const missing = "ver_00000000000000000000000000";
    expect((await owner.get(`${a.versions}/${missing}`)).statusCode).toBe(404);
    expect((await owner.send("POST", `${a.versions}/${missing}/rollback`, {})).statusCode).toBe(404);
    expect((await owner.send("POST", `${a.versions}/${missing}/restore`, {})).statusCode).toBe(404);
  });

  test("another workspace's member cannot list, read, roll back or restore", async () => {
    const owner = await signUp(stack.app);
    const stranger = await signUp(stack.app);
    const a = await twoVersions(owner);
    expect((await stranger.get(a.versions)).statusCode).toBe(404);
    expect((await stranger.get(`${a.versions}/${a.v1.id}`)).statusCode).toBe(404);
    expect((await stranger.send("POST", `${a.versions}/${a.v1.id}/rollback`, {})).statusCode).toBe(404);
    expect((await stranger.send("POST", `${a.versions}/${a.v1.id}/restore`, {})).statusCode).toBe(404);
    expect((await owner.get(a.agent)).json().publishedVersionId).toBe(a.v2.id);
  });
});
