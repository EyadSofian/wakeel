import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { catalogueIssues } from "../src/i18n/check";
import { LocaleProvider, type MessageFormat, useLocaleOf } from "../src/i18n/provider";

const en = { "greet.hello": "Hello {name}", "brand.name": "Wakeelk" } as const;
const ar = { "greet.hello": "مرحبًا {name}", "brand.name": "Wakeelk" } as const;
type Key = keyof typeof en;
const catalogues = { en, ar };

function Probe() {
  const { t, locale, formatNumber } = useLocaleOf<Key>();
  return createElement("p", null, `${locale}|${t("greet.hello", { name: "Eyad" })}|${formatNumber(1234)}`);
}

const render = (initial: "en" | "ar", format?: MessageFormat) =>
  renderToString(
    createElement(LocaleProvider<Key>, { catalogues, initial, ...(format ? { format } : {}) }, createElement(Probe)),
  );

describe("LocaleProvider", () => {
  test.each([
    ["en", "Hello Eyad"],
    ["ar", "مرحبًا Eyad"],
  ] as const)("renders %s from its own catalogue, numbers in that locale", (locale, greeting) => {
    expect(render(locale)).toContain(`${locale}|${greeting}|${new Intl.NumberFormat(locale).format(1234)}`);
  });

  test("an app's own formatting runs before placeholders are filled", () => {
    expect(render("ar", (message, _params, locale) => `${locale}:${message}`)).toContain("ar:مرحبًا Eyad");
  });

  test("a hook outside the provider says what is wrong", () => {
    expect(() => renderToString(createElement(Probe))).toThrow(/inside a LocaleProvider/);
  });
});

describe("catalogueIssues", () => {
  test("agreeing catalogues have none", () => {
    expect(catalogueIssues(en, ar, { notArabic: ["brand.name"] })).toEqual([]);
  });

  test("names each problem by key", () => {
    expect(
      catalogueIssues(
        { a: "One {x}", b: "Two", c: "Three", d: "Wow!" },
        { a: "واحد", b: "", c: "Three", d: "رائع", e: "زائد" },
      ),
    ).toEqual([
      "e: in Arabic only",
      "a: placeholders differ",
      "b: empty in Arabic",
      "b: no Arabic script",
      "c: no Arabic script",
      "d: exclamation mark",
    ]);
  });

  test("shouted labels are checked only when the allowed capitals are given", () => {
    const loud = { a: "Open the API SETTINGS" };
    const arabic = { a: "افتح إعدادات API" };
    expect(catalogueIssues(loud, arabic)).toEqual([]);
    expect(catalogueIssues(loud, arabic, { capitals: ["API"] })).toEqual(["a: shouted SETTINGS"]);
  });

  test("a key missing in Arabic is reported once", () => {
    expect(catalogueIssues({ a: "One" }, {})).toEqual(["a: missing in Arabic"]);
  });
});
