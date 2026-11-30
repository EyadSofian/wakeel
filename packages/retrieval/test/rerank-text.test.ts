import { RTL_FIXTURES } from "@wakeel/testing/fixtures/rtl";
import { describe, expect, it } from "vitest";
import { RERANK_TEXT_CHARS, rerankText } from "../src/rerank-text";

const candidate = (text: string, headingPath: string[] = []) => ({ headingPath, text });

describe("rerankText", () => {
  it("keeps a short passage whole, with its headings first", () => {
    expect(rerankText(candidate("مدة الكورس 40 ساعة.", ["Primavera P6", "المدة"]))).toBe(
      "Primavera P6\nالمدة\nمدة الكورس 40 ساعة.",
    );
  });

  it("cuts a long passage at a word boundary within the budget", () => {
    const word = "التخطيط ";
    const text = word.repeat(400);
    const out = rerankText(candidate(text, ["Primavera"]), 300);
    expect(out.length).toBeLessThanOrEqual(300);
    expect(out.startsWith("Primavera\nالتخطيط")).toBe(true);
    // A whole word at the end, never half of one.
    expect(out.endsWith("التخطيط")).toBe(true);
  });

  it("cuts inside a word only when the passage has no space to cut at", () => {
    expect(rerankText(candidate("x".repeat(1000)), 120)).toHaveLength(120);
  });

  it("never splits a surrogate pair", () => {
    const out = rerankText(candidate(`${"a".repeat(99)}😀tail`), 100);
    expect(out).toBe("a".repeat(99));
  });

  it("has a default budget that keeps most passages whole and trims the long tail", () => {
    // Production chunks, 30 Nov: median 323, p95 1,307, max 1,822 characters.
    expect(RERANK_TEXT_CHARS).toBeGreaterThanOrEqual(600);
    expect(RERANK_TEXT_CHARS).toBeLessThan(1_307);
  });

  it("leaves every Arabic and mixed-direction fixture unchanged when it fits", () => {
    for (const f of RTL_FIXTURES) expect(rerankText(candidate(f.text))).toBe(f.text);
  });
});
