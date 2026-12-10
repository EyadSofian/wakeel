import type { ModelSummary } from "@wakeel/contracts";
import { describe, expect, test } from "vitest";
import { embeddingModelFor, hasMissingKeys, missingKeys } from "./create";

const model = (id: string, provider: ModelSummary["provider"], kind: ModelSummary["kind"], keySet: boolean) =>
  ({
    id,
    provider,
    kind,
    keySet,
    contextWindow: 1000,
    capabilities: { vision: false, caching: false, structuredOutput: true },
    autonomy: "untested",
    prices: null,
  }) satisfies ModelSummary;

const terra = (keySet: boolean) => model("gpt-6.1-terra", "openai", "chat", keySet);
const embedding = (keySet: boolean) => model("text-embedding-3-large", "openai", "embedding", keySet);

describe("missingKeys", () => {
  test("nothing is missing when the agent's provider and an embedding model have keys", () => {
    const m = missingKeys([terra(true), embedding(true)], "gpt-6.1-terra", true);
    expect(m).toEqual({ embedding: false });
    expect(hasMissingKeys(m)).toBe(false);
  });

  test("a workspace with no keys at all is stopped before anything is created", () => {
    const m = missingKeys([terra(false), embedding(false)], "gpt-6.1-terra", true);
    expect(m).toEqual({ chat: "openai", embedding: true });
    expect(hasMissingKeys(m)).toBe(true);
  });

  test("the embedding key matters only when there are files", () => {
    expect(missingKeys([terra(true), embedding(false)], "gpt-6.1-terra", false)).toEqual({ embedding: false });
    expect(missingKeys([terra(true), embedding(false)], "gpt-6.1-terra", true)).toEqual({ embedding: true });
  });

  test("the workspace's own default model decides which provider needs a key", () => {
    const claude = model("claude-sonnet-5-5", "anthropic", "chat", false);
    expect(missingKeys([terra(true), claude, embedding(true)], "claude-sonnet-5-5", false)).toEqual({
      chat: "anthropic",
      embedding: false,
    });
  });
});

test("embeddingModelFor prefers text-embedding-3-large among the models with a key", () => {
  const small = model("text-embedding-3-small", "openai", "embedding", true);
  expect(embeddingModelFor([small, embedding(true)])).toBe("openai:text-embedding-3-large");
  expect(embeddingModelFor([small, embedding(false)])).toBe("openai:text-embedding-3-small");
  expect(embeddingModelFor([embedding(false)])).toBeUndefined();
});
