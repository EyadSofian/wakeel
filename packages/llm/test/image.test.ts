import { MockImageModelV4 } from "ai/test";
import { describe, expect, test, vi } from "vitest";
import { createLlm, IMAGE_MODELS, type UsageEvent } from "../src/client";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const context = { workspaceId: "ws_01m7a256m0a13warwhczsjhx9g", mode: "live" as const };

function setup(key: string | undefined, fail = false) {
  const calls: { size?: string; aspectRatio?: string; prompt?: unknown }[] = [];
  const model = new MockImageModelV4({
    doGenerate: async (options) => {
      calls.push({ size: options.size, aspectRatio: options.aspectRatio, prompt: options.prompt });
      if (fail) throw new Error("content policy");
      return { images: [png], warnings: [], response: { timestamp: new Date(0), modelId: "m", headers: {} } };
    },
  });
  const usage: UsageEvent[] = [];
  const image = vi.fn(() => model);
  const llm = createLlm({
    credentials: { platformKey: async () => (key ? { apiKey: key } : undefined), workspaceKey: async () => undefined },
    models: { language: () => never(), embedding: () => never(), image },
    onUsage: async (e) => {
      usage.push(e);
    },
    retries: 0,
  });
  return { llm, calls, usage, image };
}
const never = (): never => {
  throw new Error("not used");
};

describe("generateImage (ADR-120 §2)", () => {
  test("makes one image on the platform key and meters it as an image, not as tokens", async () => {
    const { llm, calls, usage, image } = setup("platform-key");
    const out = await llm.generateImage({
      provider: "openai",
      prompt: "ملصق لدورة الذكاء الاصطناعي",
      size: "1024x1536",
      purpose: "agent.image",
      context,
    });
    expect(out.image).toEqual(png);
    expect(out.mediaType).toBe("image/png");
    expect(image).toHaveBeenCalledWith(
      "openai",
      IMAGE_MODELS.openai.model,
      expect.objectContaining({ source: "platform" }),
    );
    expect(calls[0]?.size).toBe("1024x1536");
    expect(usage).toEqual([
      expect.objectContaining({
        kind: "images",
        images: 1,
        costMicroUsd: IMAGE_MODELS.openai.costMicroUsd,
        mode: "live",
      }),
    ]);
  });

  test("Gemini gets an aspect ratio instead of a size", async () => {
    const { llm, calls } = setup("platform-key");
    await llm.generateImage({ provider: "google", prompt: "x", size: "1536x1024", purpose: "agent.image", context });
    expect(calls[0]).toMatchObject({ aspectRatio: "3:2" });
  });

  test("no platform key, or a provider failure, is a coded error and records nothing", async () => {
    const none = setup(undefined);
    await expect(
      none.llm.generateImage({ provider: "google", prompt: "x", size: "1024x1024", purpose: "agent.image", context }),
    ).rejects.toMatchObject({ code: "model_not_configured" });
    const failing = setup("platform-key", true);
    await expect(
      failing.llm.generateImage({
        provider: "openai",
        prompt: "x",
        size: "1024x1024",
        purpose: "agent.image",
        context,
      }),
    ).rejects.toMatchObject({ code: "image_generation_failed" });
    expect([...none.usage, ...failing.usage]).toEqual([]);
  });
});
