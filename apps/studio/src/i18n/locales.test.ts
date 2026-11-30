import { describe, expect, test } from "vitest";
import {
  DIRECTION,
  detectLocale,
  isLocale,
  LOCALE_STORAGE_KEY,
  LOCALES,
  type LocaleStore,
  persistLocale,
} from "./locales";
import { ar } from "./messages/ar";
import { en, type MessageKey } from "./messages/en";
import { interpolate } from "./provider";

/** A storage double, so these tests need no DOM. */
const store = (initial: Record<string, string> = {}): LocaleStore & { readonly data: Map<string, string> } => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
};

/** Storage that exists but refuses, as a locked-down or full browser profile does. */
const hostileStore = (): LocaleStore => ({
  getItem: () => {
    throw new Error("storage disabled");
  },
  setItem: () => {
    throw new Error("storage disabled");
  },
});

describe("catalogues", () => {
  test("Arabic translates every English key", () => {
    const missing = (Object.keys(en) as MessageKey[]).filter((k) => ar[k] === undefined || ar[k] === "");
    expect(missing).toEqual([]);
  });

  test("Arabic adds no key English does not have", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
  });

  test("every message carrying a placeholder keeps it in both locales", () => {
    const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort();
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(placeholders(ar[key]), `placeholders differ for ${key}`).toEqual(placeholders(en[key]));
    }
  });

  test("interface copy is actually Arabic, not an untranslated copy", () => {
    // The brand lockup is the one deliberate bilingual exception (ADR-066).
    const exempt = new Set<MessageKey>(["brand.name", "brand.nameAr"]);
    const arabic = /[؀-ۿ]/;
    for (const key of Object.keys(en) as MessageKey[]) {
      if (exempt.has(key)) continue;
      expect(arabic.test(ar[key]), `${key} has no Arabic script`).toBe(true);
    }
  });

  test("no interface copy uses an exclamation mark (design system §3)", () => {
    for (const key of Object.keys(en) as MessageKey[]) {
      expect(en[key], key).not.toMatch(/!/);
      expect(ar[key], key).not.toMatch(/!/);
    }
  });
});

describe("direction", () => {
  test("each locale declares a direction", () => {
    for (const locale of LOCALES) expect(DIRECTION[locale]).toMatch(/^(ltr|rtl)$/);
  });

  test("Arabic is right to left", () => {
    expect(DIRECTION.ar).toBe("rtl");
  });
});

describe("isLocale", () => {
  test.each([
    ["en", true],
    ["ar", true],
    ["fr", false],
    ["EN", false],
    ["", false],
    [undefined, false],
    [null, false],
    [42, false],
  ])("isLocale(%o) is %s", (value, expected) => {
    expect(isLocale(value)).toBe(expected);
  });
});

describe("detectLocale", () => {
  test("a saved choice wins over the browser", () => {
    expect(detectLocale(["en-GB", "en"], store({ [LOCALE_STORAGE_KEY]: "ar" }))).toBe("ar");
  });

  test("falls back to the browser's languages when nothing is saved", () => {
    expect(detectLocale(["ar-EG", "en"], store())).toBe("ar");
  });

  test("matches on the base tag, not the region", () => {
    expect(detectLocale(["AR-sa"], store())).toBe("ar");
  });

  test("skips languages we do not have and takes the first we do", () => {
    expect(detectLocale(["fr-FR", "de", "ar"], store())).toBe("ar");
  });

  test("English when nothing matches", () => {
    expect(detectLocale(["fr-FR", "de"], store())).toBe("en");
  });

  test("English when there is nothing to go on", () => {
    expect(detectLocale([], store())).toBe("en");
  });

  test("a corrupt saved value is ignored rather than trusted", () => {
    expect(detectLocale(["ar"], store({ [LOCALE_STORAGE_KEY]: "klingon" }))).toBe("ar");
  });

  test("storage that throws does not take the page down", () => {
    expect(detectLocale(["ar"], hostileStore())).toBe("ar");
  });

  test("no storage at all is fine", () => {
    expect(detectLocale(["ar"], null)).toBe("ar");
  });
});

describe("persistLocale", () => {
  test("saves the choice", () => {
    const s = store();
    persistLocale("ar", s);
    expect(s.data.get(LOCALE_STORAGE_KEY)).toBe("ar");
  });

  test("storage that throws does not take the page down", () => {
    expect(() => persistLocale("ar", hostileStore())).not.toThrow();
  });

  test("no storage at all is fine", () => {
    expect(() => persistLocale("ar", null)).not.toThrow();
  });
});

describe("interpolate", () => {
  test("fills a placeholder", () => {
    expect(interpolate("Sent to {email}.", { email: "a@b.test" })).toBe("Sent to a@b.test.");
  });

  test("fills a placeholder in Arabic copy", () => {
    expect(interpolate(ar["auth.verify.subtitle"], { email: "a@b.test" })).toContain("a@b.test");
  });

  test("fills the same placeholder everywhere it appears", () => {
    expect(interpolate("{a} and {a}", { a: "x" })).toBe("x and x");
  });

  test("formats numbers as text", () => {
    expect(interpolate("{n} left", { n: 3 })).toBe("3 left");
  });

  test("leaves an unknown placeholder visible rather than blanking it", () => {
    expect(interpolate("Hello {name}.", {})).toBe("Hello {name}.");
  });

  test("returns the template untouched when there is nothing to fill", () => {
    expect(interpolate("Welcome back")).toBe("Welcome back");
  });

  test("does not treat user-supplied braces as a second round of substitution", () => {
    expect(interpolate("Hi {name}.", { name: "{email}" })).toBe("Hi {email}.");
  });
});
