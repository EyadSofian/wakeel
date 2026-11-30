import { type Column, newElementId } from "@wakeel/contracts";
import { PgDialect } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import { compileRowFilter } from "../src/tables/filter";

const column = {
  id: newElementId("col"),
  name: "order",
  type: "string",
  required: false,
  unique: false,
  searchable: false,
} satisfies Column;
const dialect = new PgDialect();

test("parameterises column IDs and Arabic, mixed-direction and punctuation values", () => {
  const baseline = dialect.sqlToQuery(compileRowFilter([column], { order: { contains: "reference" } })).sql;
  const variants = ["القاهرة", "طلب ORD-12", "سعر % و _", "apostrophe's", "سطر\nجديد", "🌍"];
  for (let i = 0; i < 60; i++) {
    for (const value of variants) {
      const sample = `${value} ${i}`;
      const query = dialect.sqlToQuery(compileRowFilter([column], { order: { contains: sample } }));
      expect(query.sql).toBe(baseline);
      expect(query.params).toEqual([column.id, sample]);
    }
  }
});

test("rejects unknown columns, type mismatches and empty expressions", () => {
  for (const value of [
    { unknown: { eq: "x" } },
    { order: { eq: 7 } },
    {},
    { not: {} },
    { order: { eq: "x", extra: "y" } },
  ]) {
    expect(() => compileRowFilter([column], value)).toThrow();
  }
});

test("says which column and which operator shape went wrong, so a model can fix its query", () => {
  const detail = (value: unknown) => {
    try {
      compileRowFilter([column], value);
    } catch (error) {
      return (error as { detail?: string }).detail;
    }
    return undefined;
  };
  expect(detail({ order: { eq: "x", ne: "y" } })).toBe(
    "Write order as { order: { eq: value } }: one operator per column, one of eq, ne, gt, gte, lt, lte, in, contains, startsWith, isNull.",
  );
  expect(detail({ code: { eq: "861" } })).toBe('"code" is not a column of this table. Columns: order.');
  expect(detail({ code: "861" })).toBe('"code" is not a column of this table. Columns: order.');
});

/**
 * ADR-074: the shorthand models write first. In production (2026-11-30/12-01) about half of the
 * Engosoft bot's `courses` calls were `{ code: "861" }` and failed, each costing a model call.
 */
test("a bare value is equality, an array is membership and null is is-null", () => {
  const compiled = (value: unknown) => dialect.sqlToQuery(compileRowFilter([column], value));
  expect(compiled({ order: "861" })).toEqual(compiled({ order: { eq: "861" } }));
  expect(compiled({ order: ["861", "106"] })).toEqual(compiled({ order: { in: ["861", "106"] } }));
  expect(compiled({ order: null })).toEqual(compiled({ order: { isNull: true } }));
  expect(compiled({ and: [{ order: "861" }, { not: { order: "106" } }] })).toEqual(
    compiled({ and: [{ order: { eq: "861" } }, { not: { order: { eq: "106" } } }] }),
  );
  // Arabic and mixed-direction values pass through unchanged.
  expect(compiled({ order: "طلب ORD-12" })).toEqual(compiled({ order: { eq: "طلب ORD-12" } }));
});
