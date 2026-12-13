import { ERRORS, fill } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { primeCatalogue } from "./catalogues";
import { ar } from "./messages/ar";
import { ERRORS_AR } from "./messages/ar/errors";
import { errorText, localiseProblem, readParams } from "./problems";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

primeCatalogue("ar", ar, ERRORS_AR);

describe("the Arabic error table", () => {
  test.each(Object.keys(ERRORS))("%s keeps every placeholder and is Arabic", (code) => {
    const en = ERRORS[code as keyof typeof ERRORS];
    const ar = ERRORS_AR[code as keyof typeof ERRORS_AR];
    expect(placeholders(ar.title)).toEqual(placeholders(en.title));
    expect(placeholders(ar.fix)).toEqual(placeholders(en.fix));
    expect(ar.title + ar.fix).toMatch(/[؀-ۿ]/);
    expect(ar.title + ar.fix).not.toContain("!");
  });
});

describe("readParams", () => {
  test("reads the values a template was filled with", () => {
    expect(readParams("Ask {name} in {place}.", "Ask Sara (admin) in Cairo.")).toEqual({
      name: "Sara (admin)",
      place: "Cairo",
    });
  });
  test("a sentence not written from the template", () => {
    expect(readParams("Ask {name}.", "Something else")).toBeUndefined();
  });
  test("regex characters in the template are literal", () => {
    expect(readParams("Costs $5 (per {unit}).", "Costs $5 (per day).")).toEqual({ unit: "day" });
  });
});

describe("localiseProblem", () => {
  const filledCode = (Object.keys(ERRORS) as (keyof typeof ERRORS)[]).find(
    (c) => placeholders(ERRORS[c].fix).length > 0,
  );

  test("English returns what the api sent", () => {
    const sent = { code: "not_found", title: "x", fix: "y" };
    expect(localiseProblem(sent, "en")).toEqual({ title: "x", fix: "y" });
  });

  test("Arabic swaps a fixed sentence", () => {
    const { title, fix } = ERRORS.not_found;
    expect(localiseProblem({ code: "not_found", title, fix }, "ar")).toEqual(ERRORS_AR.not_found);
  });

  test("Arabic keeps the values the api filled in", () => {
    if (filledCode === undefined) throw new Error("no error with a placeholder");
    const en = ERRORS[filledCode];
    const params = Object.fromEntries(placeholders(en.fix).map((p) => [p, `«${p}-value»`]));
    const out = localiseProblem({ code: filledCode, title: fill(en.title, params), fix: fill(en.fix, params) }, "ar");
    for (const value of Object.values(params)) expect(out.fix).toContain(value);
    expect(out.fix).toMatch(/[؀-ۿ]/);
  });

  test("a hand-written server sentence stays as sent", () => {
    expect(localiseProblem({ code: "not_found", title: "Bot 12 is gone", fix: "Ask support." }, "ar")).toEqual({
      title: "Bot 12 is gone",
      fix: "Ask support.",
    });
  });

  test("an unknown code stays as sent", () => {
    expect(localiseProblem({ code: "made_up", title: "t", fix: "f" }, "ar")).toEqual({ title: "t", fix: "f" });
  });

  test("errorText gives a code's own sentences", () => {
    expect(errorText("not_found", "ar")).toEqual(ERRORS_AR.not_found);
    expect(errorText("not_found", "en").title).toBe(ERRORS.not_found.title);
  });
});
