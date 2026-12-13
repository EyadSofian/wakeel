import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkRepository, checkSource, isCopy } from "../lint-rules/studio-i18n";

const rules = (source: string) => checkSource("apps/studio/src/x.tsx", source).map((f) => `${f.rule} ${f.match}`);

describe("reports copy that bypasses the catalogue", () => {
  test.each([
    ["export const A = () => <p>Save</p>;", ["text Save"]],
    ["export const A = () => <p>حفظ</p>;", ["text حفظ"]],
    ['export const A = () => <p>{"Save"}</p>;', ["string Save"]],
    ["export const A = () => <p>{`Saved " + "$" + "{n}`}</p>;", ["string Saved"]],
    ['export const A = () => <button aria-label="Close" />;', ['attribute aria-label="Close"']],
    ['export const A = () => <input placeholder={"Search"} />;', ['attribute placeholder="Search"']],
    ['export const A = () => <Empty title="Nothing here" />;', ['attribute title="Nothing here"']],
    [
      'export const A = () => <><b>Name</b> and <i title="Bold">{v}</i></>;',
      ["text Name", "text and", 'attribute title="Bold"'],
    ],
  ])("%s", (source, expected) => {
    expect(rules(source)).toEqual(expected);
  });
});

describe("allows", () => {
  test.each([
    ['export const A = () => <p>{t("save")}</p>;'],
    ["export const A = () => <p>{name}</p>;"],
    ["export const A = () => <p> · </p>;"],
    ["export const A = () => <p>{count} / 100</p>;"],
    ["export const A = () => <p>Wakeelk</p>;"],
    ["export const A = () => <code>JSON</code>;"],
    ["export const A = () => <code>API · URL</code>;"],
    ['export const A = () => <div className="flex gap-2" data-testid="row" />;'],
    ['export const A = () => <a href="/agents" lang="en" />;'],
    ['export const A = () => <p title={t("x")} aria-label={label} />;'],
    ['export const A = () => <Icon weight="fill" />;'],
  ])("%s", (source) => {
    expect(rules(source)).toEqual([]);
  });
});

describe("isCopy", () => {
  test("brand and technical names alone are not copy", () => {
    expect(isCopy("Wakeelk")).toBe(false);
    expect(isCopy("JSON, URL")).toBe(false);
    expect(isCopy("12 ms")).toBe(false);
  });
  test("words beside them are", () => {
    expect(isCopy("Copy the URL")).toBe(true);
  });
});

describe("checkRepository", () => {
  test("checks Studio .tsx files and skips tests and the gallery", () => {
    const root = mkdtempSync(join(tmpdir(), "studio-i18n-"));
    const put = (path: string, source: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), source);
    };
    try {
      put("apps/studio/src/a/Screen.tsx", "export const A = () => <p>Hello</p>;");
      put("apps/studio/src/a/Screen.test.tsx", "export const A = () => <p>Hello</p>;");
      put("apps/studio/src/routes/Gallery.tsx", "export const A = () => <p>Hello</p>;");
      put("apps/studio/src/a/model.ts", 'export const a = "Hello";');
      put("apps/back-office/src/B.tsx", "export const B = () => <p>Hello</p>;");
      expect(checkRepository(root).map((f) => f.path)).toEqual(["apps/studio/src/a/Screen.tsx"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
