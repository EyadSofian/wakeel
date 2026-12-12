import { describe, expect, test } from "vitest";
import { parseLabels } from "./DocumentAccess";

describe("parseLabels", () => {
  test("splits on Latin and Arabic commas, trims, drops empties and repeats", () => {
    expect(parseLabels(" hr, رواتب ،finance,, hr ")).toEqual(["hr", "رواتب", "finance"]);
    expect(parseLabels("")).toEqual([]);
    expect(parseLabels("   ،  ")).toEqual([]);
  });
});
