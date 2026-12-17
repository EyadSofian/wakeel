import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fakeModel } from "@langchain/core/testing";
import { WorkspaceCardTest, WorkspaceCardVersion } from "@wakeel/contracts";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { STUDIO, type Stack, signUp, startStack } from "./stack";

let stack: Stack;
const canary = "Bearer test-card-credential-472";
const egress = vi.fn(async (_workspaceId: string, _request: unknown) => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ title: canary }),
}));
beforeAll(async () => {
  const noSearch = async () => {
    throw new Error("No search model in card tests");
  };
  stack = await startStack({
    bridge: true,
    cardEgress: egress,
    agents: {
      llm: { chatModel: async () => fakeModel() as never, embed: noSearch, rerank: noSearch },
    },
  });
});
afterAll(async () => {
  await stack?.stop();
});

test("validates fixtures, publishes immutable workspace versions and isolates tenants", async () => {
  const owner = await signUp(stack.app);
  const outsider = await signUp(stack.app);
  const makeWorkspace = async (browser: typeof owner) => {
    const workspace = await browser.send("POST", "/v1/workspaces", {
      name: "مكتبة الكروت",
      slug: `cards-${randomBytes(4).toString("hex")}`,
    });
    expect(workspace.statusCode).toBe(201);
    return `/v1/workspaces/${workspace.json().id}/workspace-cards`;
  };
  const path = await makeWorkspace(owner);
  const otherPath = await makeWorkspace(outsider);
  const spec = parse(
    readFileSync(new URL("../../../docs/04-contracts/workspace-cards.openapi.yaml", import.meta.url), "utf8"),
  );
  const routes = spec.paths["/v1/workspaces/{workspaceId}/workspace-cards/test"].post;
  const fixture = WorkspaceCardTest.parse(routes.requestBody.content["application/json"].example);
  const { definition } = fixture;
  expect((await owner.send("POST", `${path}/test`, fixture)).statusCode).toBe(200);
  expect((await owner.send("POST", path, { fixture: { ...fixture, result: 42 } })).statusCode).toBe(400);
  const first = await owner.send("POST", path, { fixture });
  expect(first.statusCode).toBe(201);
  const { id, version } = WorkspaceCardVersion.parse(first.json());
  const next = {
    previous: { id, version },
    fixture: { ...fixture, definition: { ...definition, label: "دورات BIM" } },
  };
  expect((await outsider.send("POST", otherPath, next)).statusCode).toBe(404);
  const workspacePath = path.replace(/\/workspace-cards$/, "");
  const builder = await signUp(stack.app);
  const invited = await owner.send("POST", `${workspacePath}/invitations`, { email: builder.email, role: "builder" });
  expect(invited.statusCode, invited.body).toBe(201);
  const token = new URL(invited.json().acceptUrl).pathname.split("/").pop();
  expect((await builder.send("POST", "/v1/invitations/accept", { token })).statusCode).toBeLessThan(300);
  const second = await builder.send("POST", path, next);
  expect(second.statusCode).toBe(201);
  expect(second.json().version).toBe(2);
  expect((await owner.send("POST", path, next)).statusCode).toBe(409);
  expect((await owner.get(path)).json().data.map((card: { version: number }) => card.version)).toEqual([2]);
  expect((await owner.get(`${path}/${id}/1`)).json().definition.label).toBe(definition.label);
  expect((await outsider.get(otherPath)).json().data).toEqual([]);
  expect((await outsider.get(`${otherPath}/${id}/1`)).statusCode).toBe(404);
  const log = await owner.get(path.replace(/workspace-cards$/, "audit-log"));
  const entries = log.json().data.filter((entry: { action: string }) => entry.action === "workspace_card.published");
  expect(entries).toHaveLength(2);
  expect(entries.map((entry: { meta: { version: number } }) => entry.meta.version).sort()).toEqual([1, 2]);
  expect(JSON.stringify(entries)).not.toContain(fixture.result);

  const members = (await owner.get(`${workspacePath}/members`)).json().data as { id: string; userId: string }[];
  const membership = members.find((member) => member.userId === builder.userId);
  expect(membership).toBeDefined();
  expect(
    (await owner.send("PATCH", `${workspacePath}/members/${membership?.id}`, { role: "viewer" })).statusCode,
  ).toBeLessThan(300);
  expect((await builder.get(path)).statusCode).toBe(200);
  expect((await builder.send("POST", `${path}/test`, fixture)).statusCode).toBe(403);
  expect((await builder.send("POST", path, { fixture })).statusCode).toBe(403);

  const agent = await owner.send("POST", `${workspacePath}/agents`, { name: "Catalogue assistant" });
  const agentPath = `${workspacePath}/bots/${agent.json().botId}/agent`;
  const current = (await owner.get(agentPath)).json();
  const attached = {
    ...WorkspaceCardVersion.parse(first.json()).definition.tool,
    card: {
      id,
      version,
      label: definition.label,
      output: definition.output,
      settings: [],
      values: {},
    },
  };
  const save = async (tool: unknown, rev: number) =>
    stack.app.inject({
      method: "PUT",
      url: agentPath,
      headers: { cookie: owner.cookie, origin: STUDIO, "x-csrf-token": owner.csrf, "if-match": `"${rev}"` },
      payload: { spec: { ...current.spec, tools: [tool] } },
    });
  const saved = await save(attached, current.rev);
  expect(saved.statusCode, saved.body).toBe(200);
  expect(saved.json().spec.tools[0].card.version).toBe(1);
  const edited = await save({ ...attached, url: "https://other.example.test/courses" }, saved.json().rev);
  expect(edited.statusCode).toBe(400);
});

test("live tests only call read-only HTTP through egress using the agent's scoped secret", async () => {
  const owner = await signUp(stack.app);
  const workspace = await owner.send("POST", "/v1/workspaces", {
    name: "Live cards",
    slug: `live-${randomBytes(4).toString("hex")}`,
  });
  const ws = workspace.json().id as string;
  const agent = await owner.send("POST", `/v1/workspaces/${ws}/agents`, { name: "Lookup agent" });
  const agentPath = `/v1/workspaces/${ws}/bots/${agent.json().botId}/agent`;
  const path = `${agentPath}/workspace-cards/live-test`;
  const tool = {
    kind: "http",
    method: "GET",
    name: "course_lookup",
    description: "Find a course in the workspace catalogue.",
    url: "https://catalogue.example.com/courses/{query}",
    headers: { Authorization: { secret: "CARD_API_KEY" } },
    input: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  };
  const current = (await owner.get(agentPath)).json();
  const declare = await stack.app.inject({
    method: "PUT",
    url: agentPath,
    headers: { cookie: owner.cookie, origin: STUDIO, "x-csrf-token": owner.csrf, "if-match": `"${current.rev}"` },
    payload: { spec: { ...current.spec, tools: [tool] } },
  });
  expect(declare.statusCode, declare.body).toBe(200);
  const store = await owner.send("PUT", `/v1/workspaces/${ws}/bots/${agent.json().botId}/config/draft/CARD_API_KEY`, {
    value: canary,
  });
  expect(store.statusCode).toBe(204);
  const definition = {
    label: "البحث في Catalogue",
    tool,
    output: { type: "object", properties: { title: { type: "string" } }, required: ["title"] },
  };
  const payload = { definition, input: { query: "دورة BIM" } };
  const live = await owner.send("POST", path, payload);
  expect(live.statusCode, live.body).toBe(200);
  expect(live.json()).toEqual({ passed: true });
  expect(live.body).not.toContain(canary);
  expect(egress).toHaveBeenCalledWith(
    ws,
    expect.objectContaining({
      method: "GET",
      url: "https://catalogue.example.com/courses/%D8%AF%D9%88%D8%B1%D8%A9%20BIM",
      headers: expect.objectContaining({ Authorization: canary }),
    }),
  );
  const refused = await owner.send("POST", path, {
    ...payload,
    definition: { ...definition, tool: { ...tool, method: "POST", approval: "always" } },
  });
  expect(refused.statusCode).toBe(400);
  expect(egress).toHaveBeenCalledTimes(1);
});
