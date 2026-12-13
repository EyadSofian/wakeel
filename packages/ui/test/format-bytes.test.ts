import { describe, expect, test } from "vitest";
import { formatBytes } from "../src/dashboard/model";

/** Arabic digits depend on the runtime's CLDR; compare the words and the digits' value. */
const western = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace("٫", ".");

describe("formatBytes", () => {
  test("English keeps the short units", () => {
    expect(formatBytes(1024 * 1024, "en")).toBe("1 MB");
    expect(formatBytes(25 * 1024 ** 3, "en")).toBe("25 GB");
  });
  test("Arabic uses the common long names, not the rare abbreviations", () => {
    expect(western(formatBytes(1024 * 1024, "ar"))).toContain("ميغابايت");
    expect(western(formatBytes(25 * 1024 ** 3, "ar"))).toContain("غيغابايت");
    expect(formatBytes(1024 * 1024, "ar")).not.toMatch(/م\.ب|غ\.ب/);
  });
});
