import { describe, expect, test } from "vitest";
import { consentKeyword, contactSearchText, normalisePhone, previewText, searchQuery } from "../src/index";

describe("normalisePhone", () => {
  test.each([
    ["+20 101 234 5678", undefined, "+201012345678"],
    ["0020 101 234 5678", undefined, "+201012345678"],
    ["01012345678", "20", "+201012345678"],
    ["٠١٠١٢٣٤٥٦٧٨", "20", "+201012345678"],
    ["+٩٦٦ ٥٥ ١٢٣ ٤٥٦٧", undefined, "+966551234567"],
    ["(0101) 234-5678", "20", "+201012345678"],
    ["551234567", "966", "+966551234567"],
    ["01012345678", undefined, null],
    ["abc", "20", null],
    ["", "20", null],
    ["+12", undefined, null],
    ["+1234567890123456", undefined, null],
  ] as const)("%s (default %s) → %s", (raw, cc, expected) => {
    expect(normalisePhone(raw, cc)).toBe(expected);
  });

  test("refuses a national number when the default country code is not digits", () => {
    expect(normalisePhone("01012345678", "+20")).toBeNull();
  });
});

describe("search text", () => {
  test("spellings of one Arabic name give one search text", () => {
    const a = contactSearchText({ displayName: "أحمد عبد الرحمن" });
    expect(contactSearchText({ displayName: "احمد عبد الرحمن" })).toBe(a);
    expect(contactSearchText({ displayName: "إحمد عبدُ الرَّحمن" })).toBe(a);
  });

  test("a query typed with Arabic-Indic digits finds the stored number", () => {
    const stored = contactSearchText({ displayName: "Sara", phone: "+201012345678" });
    expect(stored).toContain(searchQuery("+٢٠١٠١٢٣٤٥٦٧٨"));
  });

  test("a mixed name and email are kept together", () => {
    expect(contactSearchText({ displayName: "Omar عمر", email: "Omar@Example.com" })).toContain("omar@example.com");
  });

  test("a non-phone phone string is kept as digits only", () => {
    expect(contactSearchText({ displayName: "x", phone: "ext 12" })).toBe("x 12");
  });

  test("a plain word query is normalised like a name", () => {
    expect(searchQuery("أحمد")).toBe(contactSearchText({ displayName: "احمد" }));
  });
});

describe("previewText", () => {
  test("collapses whitespace and returns null for nothing", () => {
    expect(previewText("  a \n\n b ")).toBe("a b");
    expect(previewText("   ")).toBeNull();
    expect(previewText(null)).toBeNull();
    expect(previewText(undefined)).toBeNull();
  });

  test("never cuts a surrogate pair", () => {
    const out = previewText("😀".repeat(10), 4) ?? "";
    expect(Array.from(out)).toEqual(["😀", "😀", "😀", "…"]);
  });

  test("keeps Arabic and mixed text whole when short", () => {
    const text = "طلبك رقم ORD-2026-45123 خرج للشحن";
    expect(previewText(text)).toBe(text);
  });
});

describe("consentKeyword", () => {
  test.each([
    ["STOP", "opt_out"],
    ["stop.", "opt_out"],
    ["  Unsubscribe  ", "opt_out"],
    ["إلغاء", "opt_out"],
    ["توقف", "opt_out"],
    ["لا ترسل", "opt_out"],
    ["START", "opt_in"],
    ["ابدأ", "opt_in"],
    ["إلغاء الطلب", null],
    ["please stop calling me about the order", null],
    ["", null],
  ] as const)("%s → %s", (body, expected) => {
    expect(consentKeyword(body)).toBe(expected);
  });

  test("nothing is a keyword", () => {
    expect(consentKeyword(null)).toBeNull();
    expect(consentKeyword(undefined)).toBeNull();
  });
});
