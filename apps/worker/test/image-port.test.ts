import { randomBytes } from "node:crypto";
import { ImageToolSpec, newId } from "@wakeel/contracts";
import { createDatabase, createWorkspace, type Database, imagesThisMonth, insertUsageEvent } from "@wakeel/db";
import { type StartedTestDatabase, startTestDatabase, superuserQuery } from "@wakeel/db/testing";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { IMAGES_PER_TURN, imagePort } from "../src/agent/image-port";
import type { AgentTurnContext } from "../src/agent/ports";

let started: StartedTestDatabase;
let db: Database;
const now = () => new Date("2026-12-18T12:00:00Z");
const signal = new AbortController().signal;
const tool = ImageToolSpec.parse({
  kind: "image",
  name: "make_poster",
  description: "Makes a course poster.",
  size: "1024x1536",
});

beforeAll(async () => {
  started = await startTestDatabase();
  db = createDatabase({ url: started.urls.rw, maxConnections: 4 });
}, 180_000);

afterAll(async () => {
  await db?.close();
  await started?.stop();
});

async function turn(mode: AgentTurnContext["mode"] = "live"): Promise<AgentTurnContext> {
  const userId = newId("usr");
  await superuserQuery(started.urls, "insert into users (id, email, name) values ($1, $2, 'Owner')", [
    userId,
    `${userId}@example.test`,
  ]);
  const { workspace } = await createWorkspace(db, {
    name: "Images",
    slug: `images-${randomBytes(4).toString("hex")}`,
    ownerUserId: userId,
  });
  return {
    workspaceId: workspace.id,
    botId: newId("bot"),
    conversationId: newId("conv"),
    turnId: newId("turn"),
    epoch: 1,
    mode,
  };
}

function fakes(ctx: AgentTurnContext) {
  const generateImage = vi.fn(async () => {
    // What the LLM client records after a made image (usage kind `images`, ADR-120 §2).
    await db.withWorkspace(ctx.workspaceId, (tx) =>
      insertUsageEvent(tx, {
        kind: "images",
        quantity: 1,
        unit: "images",
        model: "gpt-image-2",
        mode: ctx.mode,
        costMicroUsd: 40_000,
      }),
    );
    return { image: new Uint8Array([1, 2, 3]), mediaType: "image/png", model: "gpt-image-2", costMicroUsd: 40_000 };
  });
  const store = {
    put: vi.fn(async () => undefined),
    presignGet: vi.fn(async (key: string) => `https://files.example.test/${key}?sig=x`),
  };
  return { generateImage, store };
}

test("stores the image under its workspace and returns a link, at most twice a reply", async () => {
  const ctx = await turn();
  const { generateImage, store } = fakes(ctx);
  const port = imagePort({ db, llm: { generateImage }, store, now }, ctx);
  const first = await port.generate({ tool, prompt: "ملصق", idempotencyKey: "t:1", signal });
  expect(first.url).toMatch(
    new RegExp(`^https://files.example.test/workspaces/${ctx.workspaceId}/images/${ctx.botId}/.+\\.png`),
  );
  expect(generateImage).toHaveBeenCalledWith(
    expect.objectContaining({
      provider: "openai",
      size: "1024x1536",
      purpose: "agent.image",
      context: expect.objectContaining({ mode: "live" }),
    }),
  );
  expect(store.put).toHaveBeenCalledWith(
    expect.stringContaining(ctx.workspaceId),
    expect.any(Uint8Array),
    "image/png",
    { signal },
  );
  for (let i = 1; i < IMAGES_PER_TURN; i++)
    await port.generate({ tool, prompt: "x", idempotencyKey: `t:${i + 1}`, signal });
  await expect(port.generate({ tool, prompt: "x", idempotencyKey: "t:9", signal })).rejects.toMatchObject({
    code: "image_turn_limit",
  });
  expect(await db.withWorkspace(ctx.workspaceId, (tx) => imagesThisMonth(tx, now()))).toBe(IMAGES_PER_TURN);
});

test("stops at the monthly limit, counted per workspace", async () => {
  const ctx = await turn("emulator");
  const { generateImage, store } = fakes(ctx);
  await imagePort({ db, llm: { generateImage }, store, now, monthlyLimit: 1 }, ctx).generate({
    tool,
    prompt: "x",
    idempotencyKey: "a",
    signal,
  });
  await expect(
    imagePort({ db, llm: { generateImage }, store, now, monthlyLimit: 1 }, ctx).generate({
      tool,
      prompt: "x",
      idempotencyKey: "b",
      signal,
    }),
  ).rejects.toMatchObject({ code: "image_budget_exceeded" });
  const other = await turn();
  expect(await db.withWorkspace(other.workspaceId, (tx) => imagesThisMonth(tx, now()))).toBe(0);
  expect(generateImage).toHaveBeenCalledTimes(1);
});
