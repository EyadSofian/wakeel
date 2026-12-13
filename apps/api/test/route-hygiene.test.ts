import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

/**
 * Rules every route file keeps (ADR-103 §4), checked on the source so a new route cannot slip past
 * them: a path parameter is parsed with a schema, never cast.
 */
const SRC = join(import.meta.dirname, "../src");

function sources(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".ts") ? [{ file: path.slice(SRC.length + 1), text: readFileSync(path, "utf8") }] : [];
  });
}

describe("path parameters", () => {
  /** Lines matching `pattern`, as `file:line`, in every source file but the helpers themselves. */
  const lines = (pattern: RegExp) =>
    sources(SRC)
      .filter(({ file }) => file !== "params.ts")
      .flatMap(({ file, text }) =>
        text
          .split("\n")
          .map((line, i) => ({ line, at: `${file}:${i + 1}` }))
          .filter(({ line }) => pattern.test(line))
          .map(({ at }) => at),
      );

  test("are never cast: every route reads them through pathParams or bridgePathParam", () => {
    expect(lines(/\.params\s+as\b/)).toEqual([]);
  });

  test("are not parsed by hand, so a bad id gets the one documented answer", () => {
    // config-vars' `:env/:key` are names the builder types: a bad one is a field error, on purpose.
    expect(lines(/(?:\bparse|\bsafeParse)\((?:request|req|r)\.params\)/)).toEqual(["routes/config-vars.ts:68"]);
  });
});
