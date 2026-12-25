import { RTL_FIXTURES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { chunkMarkdown, estimateTokens } from "../src/chunk";
import { assertEmbeddable, chunkOptionsFor, tokenCounter } from "../src/tokens";

/** ADR-087 §2: chunk sizes and token counts in the embedding model's own tokens. */

const arabic =
  "يمكن استرجاع المنتج خلال أربعة عشر يوما من تاريخ الاستلام بشرط أن يكون في عبوته الأصلية، ويتحمل العميل رسوم الشحن.";

describe("tokenCounter", () => {
  test("counts OpenAI embedding models exactly with cl100k_base", () => {
    const c = tokenCounter("openai:text-embedding-3-large");
    expect(c.encoding).toBe("cl100k_base");
    expect(c.count("hello world")).toBe(2);
    expect(c.maxInput).toBe(8191);
    expect(tokenCounter("text-embedding-3-small").encoding).toBe("cl100k_base");
  });

  test("Arabic is far more tokens than the estimate assumed, which is why exact counts matter", () => {
    expect(tokenCounter("openai:text-embedding-3-large").count(arabic)).toBeGreaterThan(estimateTokens(arabic));
  });

  test("falls back to the estimate for a model we cannot tokenise in-process", () => {
    const c = tokenCounter("tei:bge-m3");
    expect(c.encoding).toBe("estimate");
    expect(c.count(arabic)).toBe(estimateTokens(arabic));
  });

  test("text that looks like a special token is counted, not refused", () => {
    expect(tokenCounter("openai:text-embedding-3-large").count("<|endoftext|> نهاية")).toBeGreaterThan(3);
  });

  test.each(RTL_FIXTURES)("counts mixed-direction fixture $id without throwing", (fixture) => {
    expect(tokenCounter("openai:text-embedding-3-large").count(fixture.text)).toBeGreaterThan(0);
  });
});

describe("chunkOptionsFor", () => {
  test("keeps today's chunk boundaries when sizes are counted exactly", () => {
    expect(chunkOptionsFor("openai:text-embedding-3-large")).toMatchObject({ targetTokens: 650, maxTokens: 900 });
    expect(chunkOptionsFor("tei:bge-m3")).toMatchObject({ targetTokens: 350, maxTokens: 500 });
  });

  // Real tokenising of a long text: about a second here, over five on GitHub's small runner.
  test("every chunk is within the maximum in the model's tokens, and records the exact count", {
    timeout: 30_000,
  }, () => {
    const options = chunkOptionsFor("openai:text-embedding-3-large");
    const count = tokenCounter("openai:text-embedding-3-large").count;
    const markdown = `# الاسترجاع\n\n${Array.from({ length: 80 }, () => arabic).join(" ")}\n\n## Revit 2024\n\n${arabic} Revit Structure ${arabic}`;
    const chunks = chunkMarkdown(markdown, options);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) {
      expect(count(c.text)).toBeLessThanOrEqual(options.maxTokens);
      expect(c.tokenCount).toBe(count(c.text));
    }
  });
});

describe("assertEmbeddable", () => {
  test("refuses an input over the model's limit before any model call", () => {
    const c = tokenCounter("openai:text-embedding-3-large");
    expect(() => assertEmbeddable(["قصير"], c)).not.toThrow();
    expect(() => assertEmbeddable(["word ".repeat(9000)], c)).toThrow(
      expect.objectContaining({ code: "payload_too_large" }),
    );
  });
});
