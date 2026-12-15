import { interpolate } from "@wakeel/web/i18n";
import { describe, expect, test } from "vitest";
import { formatPlurals } from "./plural";

const EN = "{count, plural, one {# run} other {# runs}}";
const AR =
  "{count, plural, =0 {لا تشغيلات} one {تشغيل واحد} two {تشغيلان} few {# تشغيلات} many {# تشغيلًا} other {# تشغيل}}";

describe("formatPlurals", () => {
  test.each([
    [0, "0 runs"],
    [1, "1 run"],
    [2, "2 runs"],
    [1200, "1,200 runs"],
  ])("English %d", (count, expected) => {
    expect(formatPlurals(EN, { count }, "en")).toBe(expected);
  });

  test.each([
    [0, "لا تشغيلات"],
    [1, "تشغيل واحد"],
    [2, "تشغيلان"],
    [3, "3 تشغيلات"],
    [11, "11 تشغيلًا"],
    [100, "100 تشغيل"],
  ])("Arabic %d uses its own form", (count, expected) => {
    // Arabic digits depend on the runtime's CLDR; compare the words and the digits' value.
    const out = formatPlurals(AR, { count }, "ar");
    const western = out.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    expect(western).toBe(expected);
  });

  test("text around the block and other placeholders survive", () => {
    const template = "{name} has {count, plural, one {# source} other {# sources}} ready.";
    expect(interpolate(formatPlurals(template, { count: 3, name: "Docs" }, "en"), { count: 3, name: "Docs" })).toBe(
      "Docs has 3 sources ready.",
    );
  });

  test("two blocks in one message", () => {
    const template = "{a, plural, one {# page} other {# pages}} of {b, plural, one {# site} other {# sites}}";
    expect(formatPlurals(template, { a: 1, b: 4 }, "en")).toBe("1 page of 4 sites");
  });

  test("a missing or non-numeric variable leaves the block visible", () => {
    expect(formatPlurals(EN, {}, "en")).toBe(EN);
    expect(formatPlurals(EN, { count: "x" }, "en")).toBe(EN);
    expect(formatPlurals(EN, undefined, "en")).toBe(EN);
  });

  test("a message without a block is unchanged", () => {
    expect(formatPlurals("Save", { count: 1 }, "en")).toBe("Save");
  });
});
