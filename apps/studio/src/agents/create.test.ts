import type { ModelSummary } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { embeddingModelFor, hasUnavailableModels, unavailableModels } from "./create";

const model = (id: string, provider: ModelSummary["provider"], kind: ModelSummary["kind"], available: boolean) =>
  ({
    id,
    provider,
    kind,
    tier: "standard",
    available,
    inPlan: true,
    keySet: available,
    contextWindow: 1000,
    capabilities: { vision: false, caching: false, structuredOutput: true },
    autonomy: "untested",
    prices: null,
  }) satisfies ModelSummary;

const terra = (available: boolean) => model("gpt-6.1-terra", "openai", "chat", available);
const embedding = (available: boolean) => model("text-embedding-3-large", "openai", "embedding", available);

/** ADR-088: the platform provides every model; the builder is never asked for a key. */
describe("unavailableModels", () => {
  test("nothing blocks when the platform offers the agent's model and an embedding model", () => {
    const m = unavailableModels([terra(true), embedding(true)], "gpt-6.1-terra", true);
    expect(m).toEqual({ embedding: false });
    expect(hasUnavailableModels(m)).toBe(false);
  });

  test("when the platform cannot serve the models, nothing is created", () => {
    const m = unavailableModels([terra(false), embedding(false)], "gpt-6.1-terra", true);
    expect(m).toEqual({ chat: "gpt-6.1-terra", embedding: true });
    expect(hasUnavailableModels(m)).toBe(true);
  });

  test("the embedding model matters only when there are sources to read", () => {
    expect(unavailableModels([terra(true), embedding(false)], "gpt-6.1-terra", false)).toEqual({ embedding: false });
    expect(unavailableModels([terra(true), embedding(false)], "gpt-6.1-terra", true)).toEqual({ embedding: true });
  });

  test("the workspace's own default model is the one checked", () => {
    const claude = model("claude-sonnet-5-5", "anthropic", "chat", false);
    expect(unavailableModels([terra(true), claude, embedding(true)], "claude-sonnet-5-5", false)).toEqual({
      chat: "claude-sonnet-5-5",
      embedding: false,
    });
  });
});

test("embeddingModelFor prefers text-embedding-3-large among the available models", () => {
  const small = model("text-embedding-3-small", "openai", "embedding", true);
  expect(embeddingModelFor([small, embedding(true)])).toBe("openai:text-embedding-3-large");
  expect(embeddingModelFor([small, embedding(false)])).toBe("openai:text-embedding-3-small");
  expect(embeddingModelFor([embedding(false)])).toBeUndefined();
});

describe("vibe helpers", () => {
  test("normaliseWebsite adds https and refuses things that are not sites", async () => {
    const { normaliseWebsite } = await import("./create");
    expect(normaliseWebsite("engosoft.com")).toBe("https://engosoft.com/");
    expect(normaliseWebsite("  http://shop.example.eg/ar  ")).toBe("http://shop.example.eg/ar");
    expect(normaliseWebsite("localhost")).toBeUndefined();
    expect(normaliseWebsite("not a url")).toBeUndefined();
    expect(normaliseWebsite("")).toBeUndefined();
  });

  test("knowledgeProgress sums pages and files and settles when every source has finished", async () => {
    const { knowledgeProgress } = await import("./create");
    const source = (kind: string, status: string, documents: number, ready: number, label = kind) => ({
      id: "kbs_01m9es2j2qzp9vvvrfg07epa01",
      label,
      kind,
      status,
      lastSyncedAt: null,
      revision: "1",
      documents,
      ready,
      failed: 0,
      error: null,
      lastFailure: null,
      stages: [],
      fileId: null,
    });
    const running = knowledgeProgress([source("crawl", "syncing", 40, 12), source("file", "pending", 0, 0)]);
    expect(running).toMatchObject({ pagesFound: 40, pagesRead: 12, files: 1, filesRead: 0, settled: false });
    // Pages found and queued (the source says ready) but not yet read: still learning.
    expect(knowledgeProgress([source("crawl", "ready", 144, 130)]).settled).toBe(false);
    expect(knowledgeProgress([{ ...source("crawl", "ready", 144, 130), failed: 14 }]).settled).toBe(true);
    const done = knowledgeProgress([
      source("crawl", "ready", 40, 40),
      source("file", "failed", 0, 0, "scan.pdf"),
      source("file", "ready", 1, 1),
    ]);
    expect(done).toMatchObject({ pagesRead: 40, files: 2, filesRead: 1, settled: true, failed: ["scan.pdf"] });
    expect(knowledgeProgress([]).settled).toBe(false);
  });
});

test("a source step stays working until its own counters finish", async () => {
  const { stepState } = await import("./create");
  const reading = {
    pagesFound: 42,
    pagesRead: 17,
    files: 2,
    filesRead: 1,
    settled: false,
    failed: [],
    crawling: false,
    stages: [],
  };
  const read = { ...reading, pagesRead: 42, filesRead: 2, settled: true };
  expect(stepState("website", { step: "learning" }, reading)).toBe("working");
  expect(stepState("files", { step: "learning" }, reading)).toBe("working");
  expect(stepState("learning", { step: "learning" }, reading)).toBe("working");
  expect(stepState("agent", { step: "learning" }, reading)).toBe("done");
  expect(stepState("draft", { step: "learning" }, reading)).toBe("waiting");
  expect(stepState("website", { step: "draft" }, read)).toBe("done");
  expect(stepState("learning", { step: "draft" }, read)).toBe("done");
  expect(stepState("draft", { step: "draft" }, read)).toBe("working");
});
