import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, STUDIO, type Stack, signUp, startStack } from "./stack";

/**
 * ADR-103 §4: a path parameter is parsed with its schema before it reaches a query. On a Studio route
 * a value that does not parse cannot name anything, so it gets the same answer as a well-formed id
 * that does not exist. The emulator keeps the Bridge's published `validation_failed` answer.
 */
let stack: Stack;

beforeAll(async () => {
  stack = await startStack({ bridge: true });
});

afterAll(async () => {
  await stack?.stop();
});

const slug = () => `p-${randomBytes(4).toString("hex")}`;
const LONG = "x".repeat(500);
const INJECTION = "conn_%27%3B--";

async function setUp(owner: Browser) {
  const ws = (await owner.send("POST", "/v1/workspaces", { name: "Params", slug: slug() })).json().id as string;
  const bot = (await owner.send("POST", `/v1/workspaces/${ws}/bots`, { name: "النور", slug: slug() })).json()
    .id as string;
  const connections = `/v1/workspaces/${ws}/bots/${bot}/connections`;
  const conn = await owner.send("POST", connections, {
    name: "Receiver",
    target: "production",
    webhookUrl: "https://receiver.example.test/hook",
    subscribedEvents: ["message.created"],
  });
  expect(conn.statusCode, conn.body).toBe(201);
  return { ws, bot, connections, conn: conn.json().id as string };
}

describe("Studio routes answer a malformed path id as not found", () => {
  test("connections, keys, deliveries, workflows, model keys, evals and knowledge", async () => {
    const owner = await signUp(stack.app);
    const { ws, bot, connections, conn } = await setUp(owner);
    const cases: [string, "GET" | "POST" | "PUT" | "DELETE", unknown?][] = [
      [`/v1/workspaces/${ws}/bots/not-a-bot/connections`, "GET"],
      [`/v1/workspaces/${ws}/bots/${LONG}/connections`, "GET"],
      [`${connections}/${INJECTION}`, "GET"],
      [`${connections}/${LONG}`, "GET"],
      [`${connections}/${conn}/keys/not-a-key`, "DELETE"],
      [`${connections}/${conn}/deliveries/not-an-event/replay`, "POST"],
      [`${connections}/${conn}/deliveries/evt_${LONG}/replay`, "POST"],
      [`/v1/workspaces/${ws}/bots/${bot}/workflows/${LONG}`, "DELETE"],
      [`/v1/workspaces/${ws}/bots/${bot}/workflows/not%20a%20doc`, "DELETE"],
      [`/v1/workspaces/${ws}/model-keys/not-a-provider`, "PUT", { apiKey: "sk-test-not-used-000000000000" }],
      [`/v1/workspaces/${ws}/model-keys/not-a-provider`, "DELETE"],
      [`/v1/workspaces/${ws}/bots/${bot}/evals/runs/not-a-run`, "GET"],
      [`/v1/workspaces/${ws}/bots/not-a-bot/evals/suites`, "GET"],
      [`/v1/workspaces/${ws}/bots/${bot}/knowledge-bases/not-a-kb/documents`, "GET"],
    ];
    for (const [url, method, body] of cases) {
      const res = method === "GET" ? await owner.get(url) : await owner.send(method, url, body);
      expect(res.statusCode, `${method} ${url.slice(0, 120)}: ${res.body}`).toBe(404);
      expect(res.json().code).toBe("not_found");
    }
  });

  test("a well-formed workflow id that does not exist gets the same answer as a malformed one", async () => {
    const owner = await signUp(stack.app);
    const { ws, bot } = await setUp(owner);
    const res = await owner.send("DELETE", `/v1/workspaces/${ws}/bots/${bot}/workflows/wf_missing`);
    expect(res.statusCode, res.body).toBe(404);
    expect(res.json().code).toBe("not_found");
  });
});

describe("framework refusals are problem documents", () => {
  test("a path segment longer than any id is not found, and the path is not echoed", async () => {
    const owner = await signUp(stack.app);
    const res = await owner.get(`/v1/workspaces/${"w".repeat(400)}/bots`);
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().code).toBe("not_found");
    expect(res.body).not.toContain("wwwwwwwwww");
  });

  test("a path that is not valid percent-encoding is a validation failure", async () => {
    const res = await stack.app.inject({ method: "GET", url: "/v1/workspaces/%E0%A4%A/bots" });
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json().code).toBe("validation_failed");
  });
});

describe("sign-in provider paths", () => {
  test("an unknown provider is not configured to start, and not found on the way back", async () => {
    const start = await stack.app.inject({
      method: "POST",
      url: "/v1/auth/social/not-a-provider",
      payload: {},
      headers: { origin: STUDIO },
    });
    expect(start.json().code).toBe("provider_not_configured");
    const callback = await stack.app.inject({ method: "GET", url: "/v1/auth/callback/not-a-provider" });
    expect(callback.statusCode).toBe(404);
    expect(callback.json().code).toBe("not_found");
  });
});

describe("the emulator keeps the Bridge's answer", () => {
  test("a malformed conversation or user id is validation_failed, naming nothing internal", async () => {
    const owner = await signUp(stack.app);
    const { ws, bot } = await setUp(owner);
    const base = `/v1/workspaces/${ws}/bots/${bot}/emulator`;
    const state = await owner.get(`${base}/conversations/${"c".repeat(256)}/state`);
    expect(state.statusCode, state.body).toBe(400);
    expect(state.json().code).toBe("validation_failed");
    const user = await owner.send("PUT", `${base}/users/${"u".repeat(256)}`, {});
    expect(user.statusCode, user.body).toBe(400);
    expect(user.json().code).toBe("validation_failed");
  });

  test("an external conversation id up to the contract's 255 characters is accepted", async () => {
    const owner = await signUp(stack.app);
    const { ws, bot } = await setUp(owner);
    const id = `c${"a".repeat(254)}`;
    const res = await owner.send("POST", `/v1/workspaces/${ws}/bots/${bot}/emulator/conversations/${id}/messages`, {
      userId: "test-user",
      message: { type: "text", text: "مرحبا" },
    });
    expect(res.statusCode, res.body).toBeLessThan(300);
  });

  test("a bot id that is not a bot id is not found", async () => {
    const owner = await signUp(stack.app);
    const { ws } = await setUp(owner);
    const res = await owner.get(`/v1/workspaces/${ws}/bots/${LONG}/emulator/conversations/c1/state`);
    expect(res.statusCode, res.body).toBe(404);
  });
});
