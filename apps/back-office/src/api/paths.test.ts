import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

/**
 * Every id the Back Office puts in a request path is encoded (`apiPath`): an id read from the URL
 * bar or a response is text, and must not be able to add a segment or a query to the call.
 */
describe("request paths", () => {
  test("no api path interpolates a value without apiPath", () => {
    const source = readFileSync(new URL("./queries.ts", import.meta.url), "utf8");
    const raw = [...source.matchAll(/(?<![\w$])`\/v1\/[^`]*\/\$\{[^`]*`/g)].map((m) => m[0]);
    expect(raw).toEqual([]);
    expect(source.match(/apiPath`/g)?.length).toBeGreaterThanOrEqual(17);
  });
});
