import { describe, expect, test } from "vitest";
import {
  ConnectorToolSpec,
  compileMongo,
  compileSql,
  connectorInputSchema,
  DatabaseConnectionRequest,
  DatabaseQueryError,
  databaseValue,
  parseConnectorFixed,
  parseDatabaseUrl,
  queryValues,
} from "../src/index";

const problemOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof DatabaseQueryError) return error.problem;
    throw error;
  }
  return "accepted";
};

describe("SQL lookups", () => {
  test("each engine gets its own placeholders", () => {
    const sql = "select * from orders where phone = :phone and (city = :city or :city is null);";
    expect(compileSql(sql, "postgres")).toEqual({
      text: "select * from orders where phone = $1 and (city = $2 or $2 is null)",
      names: ["phone", "city"],
    });
    expect(compileSql(sql, "sqlserver")).toEqual({
      text: "select * from orders where phone = @phone and (city = @city or @city is null)",
      names: ["phone", "city"],
    });
    expect(compileSql(sql, "mysql")).toEqual({
      text: "select * from orders where phone = ? and (city = ? or ? is null)",
      names: ["phone", "city", "city"],
    });
  });

  test("a colon inside text, a name, a comment or a cast is not a value", () => {
    const sql = `select id::text, 'at 10:30 :no', "a:b" from t -- :no
      /* :no; delete */ where note = $x$ :no $x$ and it''s = :yes`.replace("it''s", "its");
    expect(queryValues(sql, "postgres")).toEqual(["yes"]);
    expect(queryValues("select 'it''s :no' , :yes", "postgres")).toEqual(["yes"]);
    expect(queryValues("select 'it\\' :no', `a:b` # :no\n, :yes", "mysql")).toEqual(["yes"]);
    expect(queryValues("select [a:b]]c], :yes", "sqlserver")).toEqual(["yes"]);
    expect(queryValues("select E'a\\' :no', :yes", "postgres")).toEqual(["yes"]);
  });

  test("Arabic names and text are read as they are", () => {
    expect(compileSql('select "الاسم" from العملاء where المدينة = :city', "postgres").text).toBe(
      'select "الاسم" from العملاء where المدينة = $1',
    );
  });

  test.each([
    ["", "empty"],
    ["-- nothing", "empty"],
    ["update t set a = 1", "not_a_read"],
    ["with x as (delete from t returning *) select * from x", "not_a_read"],
    ["select * into u from t", "not_a_read"],
    ["select 1; select 2", "several_statements"],
    ["select 1; drop table t", "several_statements"],
    ["select 'open", "unfinished"],
    ["select 1 /* open", "unfinished"],
    ["explain select 1", "not_a_read"],
    ["select 1;  -- done", "accepted"],
    ["(select 1) union (select 2)", "accepted"],
    ["select replace(a, 'x', 'y'), t.update, \"delete\" from t", "accepted"],
  ])("%s → %s", (sql, expected) => {
    expect(problemOf(() => compileSql(sql, "postgres"))).toBe(expected);
  });
});

describe("MongoDB lookups", () => {
  test("a value cannot bring an operator with it, and is literal inside a pattern", () => {
    const text = '{"collection":"orders","filter":{"phone":":phone","city":{"$regex":":city","$options":"i"}}}';
    expect(queryValues(text, "mongodb")).toEqual(["phone", "city"]);
    expect(compileMongo(text, { phone: '{"$ne":null}', city: ".*" }).filter).toEqual({
      phone: '{"$ne":null}',
      city: { $regex: "\\.\\*", $options: "i" },
    });
  });

  test.each([
    ["", "empty"],
    ["{", "bad_json"],
    ['{"filter":{}}', "bad_shape"],
    ['{"collection":"system.users"}', "bad_shape"],
    ['{"collection":"a","filter":{"$where":"1"}}', "operator_not_allowed"],
    ['{"collection":"a","filter":{"$or":[{"$expr":{}}]}}', "operator_not_allowed"],
    ['{"collection":"a","projection":{"b":1},"sort":{"b":-1}}', "accepted"],
  ])("%s → %s", (text, expected) => {
    expect(problemOf(() => compileMongo(text, {}))).toBe(expected);
  });
});

describe("values", () => {
  test("numbers, phones and dates typed with Arabic digits become what systems store", () => {
    expect(databaseValue("text", "٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(databaseValue("text", " طلب ٥ ")).toBe("طلب ٥");
    expect(databaseValue("number", "١٢٫٥")).toBe(12.5);
    expect(databaseValue("date", "٢٠٢٦-١٢-٠١")).toBe("2026-12-01");
  });

  test("what does not fit its type is refused, never guessed", () => {
    expect(databaseValue("number", "twelve")).toBeUndefined();
    expect(databaseValue("date", "2026-02-30")).toBeUndefined();
    expect(databaseValue("boolean", "maybe")).toBeUndefined();
    expect(databaseValue("text", { $ne: null })).toBeUndefined();
    expect(databaseValue("text", "")).toBeUndefined();
    expect(databaseValue("text", "x".repeat(501))).toBeUndefined();
  });
});

describe("the tool the model sees", () => {
  const fixed = {
    query: "select * from orders where phone = :phone and id = :order_id",
    parameters: [
      { name: "order_id", type: "number", description: "The order's number." },
      { name: "phone", endUser: "phone" },
    ],
  };

  test("asks only for values the model fills, and never shows the query or the customer's own", () => {
    const parsed = parseConnectorFixed("database", "query_database", fixed);
    expect(parsed.success).toBe(true);
    const schema = connectorInputSchema("database", "query_database", parsed.data as never);
    expect(schema).toMatchObject({
      required: ["order_id"],
      properties: { order_id: { type: "number", description: "The order's number." } },
    });
    expect(JSON.stringify(schema)).not.toMatch(/phone|select/);
  });

  test("a name used twice is refused", () => {
    const twice = { ...fixed, parameters: [{ name: "a" }, { name: "a" }] };
    expect(parseConnectorFixed("database", "query_database", twice).success).toBe(false);
  });

  test("is accepted as an agent's tool", () => {
    expect(
      ConnectorToolSpec.safeParse({
        kind: "connector",
        name: "find_order",
        description: "Finds the customer's order.",
        connector: "database",
        action: "query_database",
        connectionId: "int_01jcqz5p6q7r8s9t0v1w2x3y4z",
        fixed,
        input: { type: "object" },
      }).success,
    ).toBe(true);
  });
});

describe("the connection", () => {
  const request = {
    provider: "database",
    name: "Shop",
    engine: "postgres",
    host: "DB.Example.com",
    port: 5432,
    database: "shop",
    username: "reader",
    password: "p",
  };

  test("a name is enough; an address needs the server's certificate", () => {
    expect(DatabaseConnectionRequest.parse(request)).toMatchObject({ host: "db.example.com", srv: false });
    const byNumber = { ...request, host: "93.184.215.14" };
    expect(DatabaseConnectionRequest.safeParse(byNumber).success).toBe(false);
    const certificate = "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----";
    expect(DatabaseConnectionRequest.safeParse({ ...byNumber, certificate }).success).toBe(true);
    expect(DatabaseConnectionRequest.safeParse({ ...request, srv: true }).success).toBe(false);
    expect(DatabaseConnectionRequest.safeParse({ ...request, host: "db.example.com/x" }).success).toBe(false);
  });

  test("a pasted connection string fills the form", () => {
    expect(parseDatabaseUrl("postgresql://reader:p%40ss@db.example.com:6432/shop?sslmode=require")).toEqual({
      engine: "postgres",
      host: "db.example.com",
      port: 6432,
      srv: false,
      database: "shop",
      username: "reader",
      password: "p@ss",
    });
    expect(parseDatabaseUrl("mongodb+srv://u:p@shop.abc.mongodb.net/store")).toMatchObject({
      engine: "mongodb",
      srv: true,
      port: 27017,
      database: "store",
    });
    expect(parseDatabaseUrl("mysql://db.example.com")).toMatchObject({ username: "", password: "", database: "" });
    expect(parseDatabaseUrl("https://example.com")).toBeUndefined();
    expect(parseDatabaseUrl("db.example.com")).toBeUndefined();
  });
});
