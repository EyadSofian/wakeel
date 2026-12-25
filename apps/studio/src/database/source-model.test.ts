import { NewKnowledgeSource } from "@wakeel/contracts/browser";
import { describe, expect, test } from "vitest";
import { databaseSourceBody, databaseSourceReady, EMPTY_DATABASE_SOURCE, suggestColumns } from "./source-model";

const draft = {
  ...EMPTY_DATABASE_SOURCE,
  name: "Courses",
  connectionId: "int_01m9es2j2qzp9vvvrfg07epa01",
  query: "select id, title from courses",
  keyColumn: "id",
  titleColumn: "title",
};

describe("a database source", () => {
  test("is ready only when every part is there and the query needs no value", () => {
    expect(databaseSourceReady(EMPTY_DATABASE_SOURCE)).toBe(false);
    expect(databaseSourceReady(draft)).toBe(true);
    expect(databaseSourceReady({ ...draft, keyColumn: " " })).toBe(false);
    expect(databaseSourceReady({ ...draft, query: "select id from t where a = :b" })).toBe(false);
  });

  test("sends what the api accepts, and no schedule when it is read only on request", () => {
    expect(NewKnowledgeSource.parse(databaseSourceBody(draft)).schedule).toBe("1 day");
    expect(databaseSourceBody({ ...draft, schedule: null })).not.toHaveProperty("schedule");
  });

  test("suggests columns by name and keeps a choice that still exists", () => {
    expect(suggestColumns(["sku", "Name", "price"], { keyColumn: "", titleColumn: "" })).toEqual({
      keyColumn: "sku",
      titleColumn: "Name",
    });
    expect(suggestColumns(["a", "b"], { keyColumn: "b", titleColumn: "gone" })).toEqual({
      keyColumn: "b",
      titleColumn: "a",
    });
  });
});
