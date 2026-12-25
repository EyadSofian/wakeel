import { describe, expect, test } from "vitest";
import { exampleQuery, followQuery, readQuery } from "./query-model";

const text = (name: string) => ({ name, type: "text" as const, description: "" });

describe("reading a query while it is typed", () => {
  test("says which values it needs, or what is wrong", () => {
    expect(readQuery("select 1 where a = :order_id", "postgres", true)).toEqual({ ok: true, names: ["order_id"] });
    expect(readQuery("select 1 where a = :OrderId", "postgres", true)).toEqual({
      ok: false,
      problem: "name",
      name: "OrderId",
    });
    expect(readQuery("delete from t", "mysql", true)).toEqual({ ok: false, problem: "not_a_read" });
    const many = Array.from({ length: 11 }, (_, i) => `:v${i}`).join(", ");
    expect(readQuery(`select ${many}`, "mysql", true)).toEqual({ ok: false, problem: "tooMany" });
  });

  test("a synced query may not need a value", () => {
    expect(readQuery("select 1 where a = :id", "postgres", false)).toEqual({
      ok: false,
      problem: "noValues",
      name: "id",
    });
  });

  test("the examples are queries we accept", () => {
    for (const engine of ["postgres", "mysql", "sqlserver", "mongodb"] as const) {
      expect(readQuery(exampleQuery(engine, true), engine, true).ok).toBe(true);
      expect(readQuery(exampleQuery(engine, false), engine, false).ok).toBe(true);
    }
  });
});

describe("keeping the parameters in step", () => {
  const phone = { ...text("phone"), endUser: "phone" };
  test("keeps what was set up, adds what is new, drops what is gone", () => {
    expect(followQuery({ ok: true, names: ["id", "phone"] }, [phone, text("old")])).toEqual([text("id"), phone]);
  });
  test("a half-typed query loses nothing", () => {
    expect(followQuery({ ok: false, problem: "unfinished" }, [phone])).toEqual([phone]);
  });
});
