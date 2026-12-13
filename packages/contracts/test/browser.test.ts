import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import * as browser from "../src/browser";
import * as root from "../src/index";
import * as references from "../src/references";
import * as validate from "../src/validate/index";

/** The browser entry (ADR-102 §1): the root minus the acorn parsers, and nothing server-only. */

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?["']([^"']+)["']/gm;

/** Every bare specifier reachable from `entry` through runtime (non-type) imports. */
function reachableBareImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const bare = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of readFileSync(file, "utf8").matchAll(IMPORT)) {
      if (spec === undefined) continue;
      if (!spec.startsWith(".")) {
        bare.add(spec);
        continue;
      }
      const base = resolve(dirname(file), spec);
      const next = [`${base}.ts`, `${base}/index.ts`, base].find((p) => p.endsWith(".ts") && existsSync(p));
      if (next === undefined) throw new Error(`Cannot resolve ${spec} from ${file}`);
      visit(next);
    }
  };
  visit(entry);
  return bare;
}

describe("@wakeel/contracts/browser", () => {
  test("exports everything the root does except the definition checks", () => {
    const serverOnly = new Set([...Object.keys(references), ...Object.keys(validate)]);
    const expected = Object.keys(root)
      .filter((name) => !serverOnly.has(name))
      .sort();
    expect(Object.keys(browser).sort()).toEqual(expected);
  });

  test("never reaches acorn or a node: module", () => {
    const bare = [...reachableBareImports(`${SRC}browser.ts`)];
    expect(bare.filter((spec) => spec === "acorn" || spec.startsWith("acorn/"))).toEqual([]);
    expect(bare.filter((spec) => spec.startsWith("node:"))).toEqual([]);
    // The only runtime dependency left is zod.
    expect(bare.filter((spec) => spec !== "zod" && !spec.startsWith("zod/"))).toEqual([]);
  });

  test("the root still reaches acorn, so the walk above can see it", () => {
    expect(reachableBareImports(`${SRC}index.ts`)).toContain("acorn");
  });
});
