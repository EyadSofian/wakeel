import type { KnowledgeSourceSummary, ModelSummary } from "@wakeel/contracts/browser";
import { beforeEach, describe, expect, test, vi } from "vitest";

/**
 * p26-2: the vibe build waits for the knowledge with live stage counts. It no longer writes the
 * agent after four minutes while the website is still being read; the person can choose to write
 * it now, and the result says it was written early.
 */

const calls: string[] = [];
let sourcesAnswers: KnowledgeSourceSummary[][] = [];

vi.mock("@wakeel/web/api", () => ({
  ApiError: class extends Error {},
  networkProblem: () => ({}),
  api: async (method: string, path: string) => {
    calls.push(`${method} ${path.replace(/\/v1\/workspaces\/[^/]+/, "")}`);
    if (method === "POST" && path.endsWith("/agents")) return { botId: "bot_1", rev: 0 };
    if (method === "POST" && path.endsWith("/knowledge-bases")) return { id: "kb_1" };
    if (method === "POST" && path.endsWith("/sources")) return {};
    if (method === "GET" && path.includes("/sources")) return { data: sourcesAnswers.shift() ?? [] };
    if (path.endsWith("/agent/architect")) return { rev: 1, notes: "", spec: {} };
    throw new Error(`unexpected ${method} ${path}`);
  },
}));

vi.mock("./api", async (orig) => ({
  ...(await orig<typeof import("./api")>()),
  askArchitect: async () => {
    calls.push("architect");
    return { rev: 1, notes: "written", proposal: undefined };
  },
}));

const embedding = {
  id: "text-embedding-3-large",
  provider: "openai",
  kind: "embedding",
  tier: "standard",
  available: true,
  inPlan: true,
  keySet: true,
  contextWindow: 8191,
  capabilities: { vision: false, caching: false, structuredOutput: false },
  autonomy: "unsupported",
  prices: null,
} satisfies ModelSummary;

const crawl = (status: string, documents: number, ready: number, stages: KnowledgeSourceSummary["stages"] = []) =>
  ({
    id: "kbs_1",
    label: "https://engosoft.com/",
    kind: "crawl",
    status,
    lastSyncedAt: null,
    revision: "1",
    documents,
    ready,
    failed: 0,
    error: null,
    lastFailure: null,
    stages,
  }) as KnowledgeSourceSummary;

function fakeWait() {
  let now = 0;
  return {
    sleep: async (ms: number) => {
      now += ms;
    },
    now: () => now,
    everyMs: 60_000,
  };
}

beforeEach(() => {
  calls.length = 0;
  sourcesAnswers = [];
});

describe("waiting for the knowledge", () => {
  test("keeps waiting past four minutes while the site is still being read, then writes the agent", async () => {
    const { createAgentFrom } = await import("./create");
    // Six minutes of polls (one a minute) still reading, then everything read.
    sourcesAnswers = [
      ...Array.from({ length: 6 }, (_, i) => [crawl("syncing", 20 * (i + 1), 10 * i)]),
      [crawl("ready", 150, 150)],
    ];
    const result = await createAgentFrom({
      workspaceId: "ws_1",
      description: "شركة تدريب هندسي",
      website: "https://engosoft.com/",
      files: [],
      models: [embedding],
      onProgress: () => {},
      wait: fakeWait(),
    });
    expect(calls.filter((c) => c.startsWith("GET")).length).toBe(7);
    expect(calls.at(-1)).toBe("architect");
    expect(result.knowledge?.settled).toBe(true);
    expect(result.early).toBe(false);
  });

  test("Write the agent now stops the wait, and the result says the agent was written early", async () => {
    const { createAgentFrom } = await import("./create");
    sourcesAnswers = [[crawl("syncing", 30, 5)], [crawl("syncing", 60, 20)], [crawl("syncing", 90, 40)]];
    let polls = 0;
    const result = await createAgentFrom({
      workspaceId: "ws_1",
      description: "شركة تدريب هندسي",
      website: "https://engosoft.com/",
      files: [],
      models: [embedding],
      onProgress: (p) => {
        if (p.step === "learning" && p.knowledge) polls += 1;
      },
      proceed: () => polls >= 2,
      wait: fakeWait(),
    });
    expect(calls.filter((c) => c.startsWith("GET")).length).toBe(2);
    expect(calls.at(-1)).toBe("architect");
    expect(result.early).toBe(true);
    expect(result.knowledge?.pagesRead).toBe(20);
  });
});

describe("knowledgeProgress stages", () => {
  test("sums each stage across sources in pipeline order, and says when a crawl is still walking", async () => {
    const { knowledgeProgress } = await import("./create");
    const k = knowledgeProgress([
      crawl("syncing", 40, 12, [
        { stage: "embed", done: 14, running: 2, failed: 0 },
        { stage: "fetch", done: 40, running: 0, failed: 1 },
        { stage: "index", done: 12, running: 1, failed: 0 },
      ]),
      {
        ...crawl("ready", 1, 1, [
          { stage: "fetch", done: 1, running: 0, failed: 0 },
          { stage: "index", done: 1, running: 0, failed: 0 },
        ]),
        kind: "file",
        label: "prices.pdf",
      },
    ]);
    expect(k.crawling).toBe(true);
    expect(k.stages.map((s) => s.stage)).toEqual(["fetch", "embed", "index"]);
    expect(k.stages.find((s) => s.stage === "fetch")).toEqual({ stage: "fetch", done: 41, running: 0, failed: 1 });
    expect(k.stages.find((s) => s.stage === "index")).toEqual({ stage: "index", done: 13, running: 1, failed: 0 });
    expect(knowledgeProgress([crawl("ready", 40, 40)]).crawling).toBe(false);
  });
});
