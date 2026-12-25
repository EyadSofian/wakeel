import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { COMING, type Coming } from "./coming";
import { CATALOG, matches } from "./model";

const all: readonly Coming[] = Object.values(COMING).flat();

test("every integration that is not ready has a logo, both languages, and is named once", () => {
  for (const c of all) {
    expect(existsSync(`public/product-logos/${c.id}.svg`), c.id).toBe(true);
    expect(c.about.ar, c.id).toMatch(/\p{Script=Arabic}/u);
  }
  expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
});

test("nothing that can be connected is also listed as coming", () => {
  const ready: string[] = CATALOG.flatMap((g) => g.entries.map((e) => e.id));
  expect(all.filter((c) => ready.includes(c.id.replaceAll("-", "_"))).map((c) => c.id)).toEqual([]);
});

test("an integration is found by the name people say in Arabic", () => {
  const found = (q: string) => all.filter((c) => matches(q, c.name, c.also, c.about.ar)).map((c) => c.id);
  expect(found("ساب")).toContain("sap");
  expect(found("سلة")).toContain("salla");
});
