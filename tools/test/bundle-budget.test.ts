import { describe, expect, test } from "vitest";
import { BUDGETS, firstLoadFiles, ineffectiveDynamicImports, type Manifest, overBudget } from "../bundle-budget";

const KB = 1024;

const manifest: Manifest = {
  "index.html": {
    file: "assets/index.js",
    isEntry: true,
    imports: ["_shared.js"],
    dynamicImports: ["src/Screen.tsx"],
    css: ["assets/index.css"],
  },
  "_shared.js": { file: "assets/shared.js", imports: ["_runtime.js"] },
  "_runtime.js": { file: "assets/runtime.js", imports: ["_shared.js"] },
  "src/Screen.tsx": { file: "assets/Screen.js", imports: ["_shared.js", "_chart.js"], css: ["assets/Screen.css"] },
  "_chart.js": { file: "assets/chart.js" },
};

describe("firstLoadFiles", () => {
  test("is the entry and the closure of its static imports, cycles included", () => {
    const first = firstLoadFiles(manifest);
    expect([...first.js].sort()).toEqual(["assets/index.js", "assets/runtime.js", "assets/shared.js"]);
    expect([...first.css]).toEqual(["assets/index.css"]);
  });

  test("leaves out dynamic imports and what only they import", () => {
    const first = firstLoadFiles(manifest);
    expect(first.js.has("assets/Screen.js")).toBe(false);
    expect(first.js.has("assets/chart.js")).toBe(false);
    expect(first.css.has("assets/Screen.css")).toBe(false);
  });

  test("refuses a manifest without exactly one entry", () => {
    expect(() => firstLoadFiles({ a: { file: "a.js" } })).toThrow(/one entry/);
  });
});

describe("overBudget", () => {
  const budget = { firstLoadJs: 150 * KB, largestLazyJs: 80 * KB, css: 50 * KB };
  const lazy = { file: "assets/Screen.js", raw: 1, gzip: 10 * KB, firstLoad: false };

  test("passes at the budget", () => {
    expect(overBudget({ app: "studio", firstLoadJs: 150 * KB, largestLazy: lazy, css: 50 * KB }, budget)).toEqual([]);
  });

  test("names each budget that is exceeded, by how much it is and what it allows", () => {
    const failures = overBudget(
      { app: "back-office", firstLoadJs: 150 * KB + 1, largestLazy: { ...lazy, gzip: 81 * KB }, css: 51 * KB },
      budget,
    );
    expect(failures).toHaveLength(3);
    expect(failures[0]).toMatch(/back-office: first-load JS is 150\.0 KB gzip; the budget is 150\.0 KB/);
    expect(failures[1]).toMatch(/assets\/Screen\.js is 81\.0 KB/);
    expect(failures[2]).toMatch(/CSS is 51\.0 KB/);
  });

  test("an app with no lazy chunk has no lazy failure", () => {
    expect(overBudget({ app: "studio", firstLoadJs: 1, largestLazy: undefined, css: 1 }, budget)).toEqual([]);
  });
});

describe("ineffectiveDynamicImports", () => {
  test("finds Rolldown's warning, colour codes removed", () => {
    const log = [
      "dist/assets/index.js  959.85 kB",
      "\u001b[33m[INEFFECTIVE_DYNAMIC_IMPORT] \u001b[0msrc/routes/agency/AgencyScreen.tsx is dynamically imported by src/router.tsx but also statically imported by src/shell/Sidebar.tsx",
    ].join("\n");
    expect(ineffectiveDynamicImports(log)).toEqual([
      "[INEFFECTIVE_DYNAMIC_IMPORT] src/routes/agency/AgencyScreen.tsx is dynamically imported by src/router.tsx but also statically imported by src/shell/Sidebar.tsx",
    ]);
  });

  test("is empty for a clean build", () => {
    expect(ineffectiveDynamicImports("✓ built in 642ms")).toEqual([]);
  });
});

describe("BUDGETS", () => {
  test("cover both web apps", () => {
    expect(Object.keys(BUDGETS).sort()).toEqual(["back-office", "studio"]);
  });
});
