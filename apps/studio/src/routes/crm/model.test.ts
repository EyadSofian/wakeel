import { describe, expect, test } from "vitest";
import { amountText, formatMoney, isoToLocal, localToIso, parseAmount } from "./model";

describe("amounts", () => {
  test.each([
    ["1,250.5", "USD", 125050],
    ["12", "EGP", 1200],
    ["1250.500", "KWD", 1250500],
    ["١٢٠٫٥", "USD", null],
    ["١٢٠", "USD", 12000],
    ["12.345", "USD", null],
    ["abc", "USD", null],
    ["", "USD", null],
    ["1234567890123", "USD", null],
  ] as const)("%s in %s is %s", (text, currency, minor) => {
    expect(parseAmount(text, currency)).toBe(minor);
  });

  test("what is edited round-trips", () => {
    expect(amountText(125050, "USD")).toBe("1250.50");
    expect(amountText(1200, "EGP")).toBe("12");
    expect(parseAmount(amountText(1250500, "KWD"), "KWD")).toBe(1250500);
  });

  test("display uses the currency's digits", () => {
    expect(formatMoney(125050, "USD", "en")).toBe("$1,250.50");
    expect(formatMoney(1250500, "KWD", "en")).toContain("1,250.500");
    expect(formatMoney(100, "USD", "en")).toBe("$1");
  });
});

describe("local times", () => {
  test("a local input value round-trips through an instant", () => {
    const iso = localToIso("2026-12-17T10:30");
    expect(iso && isoToLocal(iso)).toBe("2026-12-17T10:30");
    expect(localToIso("")).toBeUndefined();
    expect(isoToLocal(null)).toBe("");
  });
});
