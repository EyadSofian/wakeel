import { catalogueIssues } from "@wakeel/web/i18n-check";
import { describe, expect, test } from "vitest";
import { ar } from "./ar";
import { en } from "./en";

/**
 * The Back Office's two catalogues stay in step, or Arabic quietly shows `undefined` where a key is
 * missing (CLAUDE.md §11). The rules, and the locale and interpolation behaviour, are shared with
 * the Studio and tested in @wakeel/web.
 */
describe("the Back Office's catalogues", () => {
  test("Arabic translates every English key, keeps its placeholders, adds nothing, and nothing shouts", () => {
    // ADR and API are names, not shouted labels.
    expect(catalogueIssues(en, ar, { capitals: ["ADR", "API"] })).toEqual([]);
  });
});
