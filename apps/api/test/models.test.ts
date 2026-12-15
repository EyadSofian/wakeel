import { randomBytes } from "node:crypto";
import { ModelKeyStatus, type ModelSummary } from "@wakeel/contracts";
import { grantEntitlement } from "@wakeel/db";
import { superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Browser, type Stack, signUp, startStack } from "./stack";

/**
 * Task 6.2: Settings → Models. Acceptance (build plan): add a key (write-only), pick defaults; the
 * key is never returned by the API.
 */
let stack: Stack;
const KEY = `sk-ant-test-${randomBytes(12).toString("hex")}`;

beforeAll(async () => {
  // The platform offers OpenAI here and not Anthropic, so both routes of ADR-088 §3.2 are covered.
  stack = await startStack({ platformProviders: ["openai"] });
});
afterAll(async () => {
  await stack?.stop();
});

async function workspace(owner: Browser) {
  const res = await owner.send("POST", "/v1/workspaces", {
    name: "Models",
    slug: `m-${randomBytes(4).toString("hex")}`,
  });
  return `/v1/workspaces/${res.json().id as string}`;
}

describe("model keys", () => {
  test("a key is stored sealed and only its last four characters ever come back", async () => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const put = await owner.send("PUT", `${ws}/model-keys/anthropic`, { apiKey: KEY });
    expect(put.statusCode, put.body).toBe(200);
    expect(ModelKeyStatus.parse(put.json())).toMatchObject({ provider: "anthropic", set: true, last4: KEY.slice(-4) });
    const list = await owner.get(`${ws}/model-keys`);
    for (const res of [put, list]) expect(res.body).not.toContain(KEY);
    expect(list.json().data.map((s: ModelKeyStatus) => [s.provider, s.set])).toEqual([
      ["anthropic", true],
      ["openai", false],
      ["google", false],
      ["openai-compatible", false],
      ["cohere", false],
      ["tei", false],
    ]);
    const stored = (await superuserQuery(
      stack.pg.urls,
      "select encode(ciphertext, 'escape') as c from workspace_secrets",
      [],
    )) as {
      c: string;
    }[];
    expect(stored.some((r) => r.c.includes(KEY))).toBe(false);
    const audit = (await superuserQuery(
      stack.pg.urls,
      "select meta::text as m from audit_log where action = 'secret.written'",
      [],
    )) as {
      m: string;
    }[];
    expect(audit.length).toBeGreaterThan(0);
    expect(audit.every((a) => !a.m.includes(KEY))).toBe(true);

    const models = (await owner.get(`${ws}/models`)).json().data as ModelSummary[];
    expect(models.find((m) => m.id === "claude-sonnet-5-5")).toMatchObject({ provider: "anthropic", keySet: true });
    expect(models.length).toBeGreaterThan(0);

    expect((await owner.send("DELETE", `${ws}/model-keys/anthropic`)).statusCode).toBe(204);
    expect((await owner.get(`${ws}/model-keys`)).json().data[0]).toMatchObject({
      provider: "anthropic",
      set: false,
      last4: null,
    });
  });

  test.each(["openai-compatible", "tei"])("a %s key needs its server's https address", async (provider) => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const missing = await owner.send("PUT", `${ws}/model-keys/${provider}`, { apiKey: KEY });
    expect(missing.json()).toMatchObject({ code: "validation_failed", errors: [{ path: "baseUrl" }] });
    const ok = await owner.send("PUT", `${ws}/model-keys/${provider}`, {
      apiKey: KEY,
      baseUrl: "https://llm.example.com/v1",
    });
    expect(ok.json()).toMatchObject({ set: true, baseUrl: "https://llm.example.com/v1" });
  });

  test("another workspace's member cannot read or write these keys", async () => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const stranger = await signUp(stack.app);
    expect((await stranger.get(`${ws}/model-keys`)).statusCode).toBe(404);
    expect((await stranger.send("PUT", `${ws}/model-keys/anthropic`, { apiKey: KEY })).statusCode).toBe(404);
  });
});

describe("platform-managed models (ADR-088)", () => {
  async function onPlan(owner: Browser, plan: "starter" | "business" | "agency") {
    const ws = await workspace(owner);
    const userId = (await owner.get("/v1/auth/session")).json().user.id as string;
    await stack.db.withWorkspace(ws.split("/").at(-1) ?? "", (tx) =>
      grantEntitlement(tx, { planKey: plan, planVersion: 1, reason: "models test", grantedBy: userId }),
    );
    return ws;
  }

  test("a provider the platform offers is available with no key; one it does not offer needs the workspace's own", async () => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const models = (await owner.get(`${ws}/models`)).json().data as ModelSummary[];
    expect(models.find((m) => m.id === "gpt-6.1-terra")).toMatchObject({ available: true, keySet: true });
    expect(models.find((m) => m.id === "text-embedding-3-large")).toMatchObject({ available: true });
    expect(models.find((m) => m.id === "claude-haiku-5-5")).toMatchObject({ available: false, keySet: false });
    // No plan in the catalogue: nothing is gated.
    expect(models.every((m) => m.inPlan)).toBe(true);
  });

  test("Starter includes standard models only, and says which are outside the plan", async () => {
    const owner = await signUp(stack.app);
    const ws = await onPlan(owner, "starter");
    const models = (await owner.get(`${ws}/models`)).json().data as ModelSummary[];
    const inPlan = Object.fromEntries(models.map((m) => [m.id, m.inPlan]));
    expect(inPlan).toMatchObject({
      "gpt-6.1-terra": true,
      "gpt-6.1-sol": false,
      "claude-opus-5-5": false,
      "text-embedding-3-large": true,
    });
    expect(models.find((m) => m.id === "gpt-6.1-sol")).toMatchObject({ tier: "advanced" });
  });

  test("a default above the plan is refused with the reason, and one inside it is saved", async () => {
    const owner = await signUp(stack.app);
    const ws = await onPlan(owner, "starter");
    const refused = await owner.send("PUT", `${ws}/model-defaults`, {
      defaultModel: "gpt-6.1-sol",
      utilityModel: null,
    });
    expect(refused.json()).toMatchObject({
      code: "validation_failed",
      errors: [{ path: "defaultModel", code: "model_not_in_plan" }],
    });
    const saved = await owner.send("PUT", `${ws}/model-defaults`, {
      defaultModel: "gpt-6.1-terra",
      utilityModel: null,
    });
    expect(saved.statusCode, saved.body).toBe(200);
  });

  test("Agency includes premium models", async () => {
    const owner = await signUp(stack.app);
    const ws = await onPlan(owner, "agency");
    const saved = await owner.send("PUT", `${ws}/model-defaults`, {
      defaultModel: "claude-opus-5-5",
      utilityModel: null,
    });
    expect(saved.statusCode, saved.body).toBe(200);
  });
});

describe("model defaults", () => {
  test("defaults are set from the registry, an unknown model is refused, and null clears one", async () => {
    const owner = await signUp(stack.app);
    const ws = await workspace(owner);
    const set = await owner.send("PUT", `${ws}/model-defaults`, {
      defaultModel: "claude-sonnet-5-5",
      utilityModel: "claude-haiku-5-5",
    });
    expect(set.json()).toEqual({ defaultModel: "claude-sonnet-5-5", utilityModel: "claude-haiku-5-5" });
    expect((await owner.get(ws)).json().settings).toEqual({
      defaultModel: "claude-sonnet-5-5",
      utilityModel: "claude-haiku-5-5",
    });
    const bad = await owner.send("PUT", `${ws}/model-defaults`, { defaultModel: "gpt-imaginary", utilityModel: null });
    expect(bad.json()).toMatchObject({
      code: "validation_failed",
      errors: [{ path: "defaultModel", code: "unknown_model" }],
    });
    const cleared = await owner.send("PUT", `${ws}/model-defaults`, {
      defaultModel: "claude-opus-5-5",
      utilityModel: null,
    });
    expect(cleared.json()).toEqual({ defaultModel: "claude-opus-5-5", utilityModel: null });
  });
});

test("reranker selection rejects chat models and survives older default-setting clients", async () => {
  const owner = await signUp(stack.app);
  const ws = await workspace(owner);
  const set = await owner.send("PUT", `${ws}/model-defaults`, {
    defaultModel: null,
    utilityModel: null,
    rerankModel: "bge-reranker-v2-m3",
  });
  expect(set.statusCode, set.body).toBe(200);
  const older = await owner.send("PUT", `${ws}/model-defaults`, { defaultModel: "gpt-4.1", utilityModel: null });
  expect(older.json().rerankModel).toBe("bge-reranker-v2-m3");
  const bad = await owner.send("PUT", `${ws}/model-defaults`, {
    defaultModel: null,
    utilityModel: null,
    rerankModel: "gpt-4.1",
  });
  expect(bad.json()).toMatchObject({
    code: "validation_failed",
    errors: [{ path: "rerankModel", code: "wrong_kind" }],
  });
  const cleared = await owner.send("PUT", `${ws}/model-defaults`, {
    defaultModel: null,
    utilityModel: null,
    rerankModel: null,
  });
  expect(cleared.json().rerankModel).toBeUndefined();
});
