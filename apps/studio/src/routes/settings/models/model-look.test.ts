import { existsSync } from "node:fs";
import type { ModelSummary } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { byProvider, modelLogo, modelName, providerLogo } from "./model-look";

const model = (id: string, provider: ModelSummary["provider"], tier: ModelSummary["tier"]) =>
  ({ id, provider, tier }) as ModelSummary;

describe("a model's name", () => {
  test.each([
    ["claude-opus-5-5", "Claude Opus 5.5"],
    ["claude-sonnet-5", "Claude Sonnet 5"],
    ["gpt-6.1-sol", "GPT-6.1 Sol"],
    ["gpt-6-luna", "GPT-6 Luna"],
    ["gpt-4.1", "GPT-4.1"],
    ["gpt-4.1-mini", "GPT-4.1 mini"],
    ["gemini-3.5-pro", "Gemini 3.5 Pro"],
  ])("%s reads %s", (id, name) => expect(modelName(id)).toBe(name));

  test.each(["claude-haiku-4-5-20251001", "llama3.3:70b", "bge-reranker-v2-m3"])("%s is left as it is", (id) =>
    expect(modelName(id)).toBe(id),
  );
});

test("every maker has a logo file, and Claude wears its own", () => {
  for (const p of ["anthropic", "openai", "google", "cohere", "openai-compatible", "tei"] as const)
    expect(existsSync(`public/product-logos/${providerLogo(p)}.svg`), p).toBe(true);
  expect(modelLogo({ id: "claude-opus-5-5", provider: "anthropic" })).toBe("claude");
  expect(existsSync("public/product-logos/claude.svg")).toBe(true);
});

test("models are grouped by maker, strongest first", () => {
  const groups = byProvider([
    model("a", "anthropic", "standard"),
    model("b", "openai", "standard"),
    model("c", "anthropic", "premium"),
  ]);
  expect(groups.map((g) => [g.provider, g.models.map((m) => m.id)])).toEqual([
    ["anthropic", ["c", "a"]],
    ["openai", ["b"]],
  ]);
});
