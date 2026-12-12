import type { ModelTier } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { planModels, platformCredentials } from "../src/platform";
import { registry } from "../src/registry";

/** ADR-088: Wakeelk's keys first, the workspace's own only where the platform offers none. */

describe("platformCredentials", () => {
  const workspace = {
    workspaceKey: async (_ws: string, provider: string) =>
      provider === "openai-compatible" ? "ws-own" : "ws-anthropic",
  };

  test("returns the platform key for an offered provider and never asks the workspace", async () => {
    const asked: string[] = [];
    const source = platformCredentials(
      { anthropic: { apiKey: "sk-platform" } },
      {
        workspaceKey: async (_ws, provider) => {
          asked.push(provider);
          return "ws-key";
        },
      },
    );
    expect(await source.platformKey("anthropic")).toEqual({ apiKey: "sk-platform" });
    expect(asked).toEqual([]);
  });

  test("a provider the platform does not offer has no platform key, so the workspace's own is used", async () => {
    const source = platformCredentials({ anthropic: { apiKey: "sk-platform" } }, workspace);
    expect(await source.platformKey("openai-compatible")).toBeUndefined();
    expect(await source.workspaceKey("ws_1", "openai-compatible")).toBe("ws-own");
  });

  test("a TEI reranker is offered only with its address", async () => {
    expect(await platformCredentials({ tei: { apiKey: "" } }, workspace).platformKey("tei")).toBeUndefined();
    expect(
      await platformCredentials({ tei: { apiKey: "", baseURL: "https://rerank.internal" } }, workspace).platformKey(
        "tei",
      ),
    ).toEqual({ apiKey: "", baseURL: "https://rerank.internal" });
  });

  test("offeredProviders lists which providers have a platform key, never the keys", () => {
    const source = platformCredentials(
      { anthropic: { apiKey: "sk-secret" }, openai: { apiKey: "sk-other" } },
      workspace,
    );
    expect(source.offeredProviders()).toEqual(["anthropic", "openai"]);
    expect(JSON.stringify(source.offeredProviders())).not.toContain("sk-");
  });
});

describe("planModels", () => {
  function setup(tiers: Record<string, ModelTier | null>) {
    let now = 0;
    const lookups: string[] = [];
    const plan = planModels({
      registry,
      planTier: async (ws) => {
        lookups.push(ws);
        return tiers[ws] ?? null;
      },
      now: () => now,
      cacheMs: 60_000,
    });
    return { plan, lookups, advance: (ms: number) => (now += ms) };
  }

  test("Starter gets standard models only; Agency gets premium; no plan gets everything", async () => {
    const { plan } = setup({ ws_starter: "standard", ws_agency: "premium" });
    expect(await plan.allowsModel("ws_starter", "gpt-6.1-terra")).toBe(true);
    expect(await plan.allowsModel("ws_starter", "claude-sonnet-5-5")).toBe(false);
    expect(await plan.allowsModel("ws_starter", "claude-opus-5-5")).toBe(false);
    expect(await plan.allowsModel("ws_agency", "claude-opus-5-5")).toBe(true);
    expect(await plan.allowsModel("ws_pilot", "claude-opus-5-5")).toBe(true);
  });

  test("knowledge models are allowed on every plan", async () => {
    const { plan } = setup({ ws_starter: "standard" });
    expect(await plan.allowsModel("ws_starter", "text-embedding-3-large")).toBe(true);
    expect(await plan.allowsModel("ws_starter", "bge-reranker-v2-m3")).toBe(true);
  });

  test("the plan is read once per workspace per minute, not on every model call", async () => {
    const { plan, lookups, advance } = setup({ ws_1: "standard" });
    await plan.allowsModel("ws_1", "gpt-6-luna");
    await plan.allowsModel("ws_1", "gpt-6-luna");
    advance(59_000);
    await plan.allowsModel("ws_1", "gpt-6-luna");
    expect(lookups).toEqual(["ws_1"]);
    advance(2_000);
    await plan.allowsModel("ws_1", "gpt-6-luna");
    expect(lookups).toEqual(["ws_1", "ws_1"]);
  });

  test("an unknown model is model_not_configured, not a plan refusal", async () => {
    const { plan } = setup({ ws_1: "premium" });
    await expect(plan.allowsModel("ws_1", "gpt-nonexistent")).rejects.toMatchObject({ code: "model_not_configured" });
  });
});
