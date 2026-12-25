import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// A bare "@fontsource/…" address is left as it is by the build: the page then asks for a file that is
// not there and quietly falls back to the system's font.
test("every font file is addressed from this folder, and is there", () => {
  const css = readFileSync(new URL("./fonts-studio.css", import.meta.url), "utf8");
  const files = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1] ?? "");
  expect(files).toHaveLength(10);
  for (const file of files) {
    expect(file).toMatch(/^\.\.\//);
    expect(existsSync(new URL(file, import.meta.url)), file).toBe(true);
  }
});
