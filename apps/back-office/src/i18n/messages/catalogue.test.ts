import { describe, expect, test } from "vitest";
import { interpolate } from "../provider";
import { ar } from "./ar";
import { en, type MessageKey } from "./en";

/**
 * The two catalogues have to stay in step, or Arabic quietly shows `undefined` where a key is
 * missing. TypeScript already requires `ar` to be a `Record<MessageKey, string>`, so a missing key
 * is a type error — but these also catch an *extra* key, an empty string, and a placeholder that
 * exists in one language and not the other.
 */

const keys = Object.keys(en) as MessageKey[];
const PLACEHOLDER = /\{(\w+)\}/g;
const placeholdersOf = (s: string) => [...s.matchAll(PLACEHOLDER)].map((m) => m[1]).sort();

describe("the message catalogues", () => {
  test("Arabic has exactly the English keys", () => {
    expect(Object.keys(ar).sort()).toEqual(keys.sort());
  });

  test.each(keys)("%s is a non-empty string in both", (key) => {
    expect(en[key].trim()).not.toBe("");
    expect(ar[key].trim()).not.toBe("");
  });

  /*
   * A placeholder that exists in one language and not the other is the bug this catches: the
   * English reads "Trial ends 12 March" and the Arabic reads "تنتهي التجربة" with the date lost.
   */
  test.each(keys)("%s uses the same placeholders in both", (key) => {
    expect(placeholdersOf(ar[key])).toEqual(placeholdersOf(en[key]));
  });

  /*
   * Arabic is a gate (CLAUDE.md §11). A key whose Arabic is identical to its English is almost
   * always an untranslated string that slipped through — the exceptions are the few that are
   * deliberately the same, and there should be none here.
   */
  test("no Arabic string is a copy of its English", () => {
    const copied = keys.filter((k) => ar[k] === en[k]);
    expect(copied).toEqual([]);
  });

  /*
   * No exclamation marks and no shouted labels (design system, CLAUDE.md §6).
   *
   * Proper nouns and document references are not shouting, so they are named rather than letting
   * the rule be dropped: ADR-078 appears in the two screens that say which design they are waiting
   * on, and Google and Wakeelk are names. Anything else in capitals is a label that should be
   * sentence case.
   */
  const ALLOWED_CAPS = /^(ADR|API)$/;

  test("no copy uses an exclamation mark or a shouted label", () => {
    for (const key of keys) {
      expect(en[key], key).not.toContain("!");
      expect(ar[key], key).not.toContain("!");
      const shouted = [...en[key].matchAll(/\b[A-Z]{3,}\b/g)].map((m) => m[0]).filter((w) => !ALLOWED_CAPS.test(w));
      expect(shouted, key).toEqual([]);
    }
  });
});

describe("interpolation", () => {
  test("fills a placeholder", () => {
    expect(interpolate(en["app.role"], { role: "Support" })).toBe("Role: Support");
  });

  /*
   * An absent parameter leaves the placeholder visible rather than producing a gap: a reviewer
   * sees `{role}` and fixes it, where an empty space reads as finished copy.
   */
  test("leaves an unfilled placeholder in place", () => {
    expect(interpolate(en["app.role"])).toContain("{role}");
    expect(interpolate(en["app.role"], {})).toContain("{role}");
  });

  test("fills the same placeholder in Arabic", () => {
    expect(interpolate(ar["state.page"], { page: 3 })).toContain("3");
  });
});
