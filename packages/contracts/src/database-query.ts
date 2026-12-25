import { z } from "zod";

/**
 * Lookups in a customer's own database (ADR-137). The builder writes the query; the model only fills
 * the values it names as `:name`. This file reads a query without running it: which values it needs,
 * whether it is one read, and how each engine wants its placeholders. Studio, the worker and the
 * gateway share it, so they never disagree about what a query is.
 *
 * It is not what keeps the data safe. Values are bound by the driver and never become part of the
 * query, and the gateway runs everything in a read-only transaction. These checks catch mistakes
 * early and say what to change.
 */

export const DATABASE_ENGINES = ["postgres", "mysql", "sqlserver", "mongodb"] as const;
export const DatabaseEngine = z.enum(DATABASE_ENGINES);
export type DatabaseEngine = z.infer<typeof DatabaseEngine>;
export type SqlEngine = Exclude<DatabaseEngine, "mongodb">;

export const DATABASE_PORTS: Record<DatabaseEngine, number> = {
  postgres: 5432,
  mysql: 3306,
  sqlserver: 1433,
  mongodb: 27017,
};

/** One value of a query. `endUser` takes it from the customer's own record, so the model cannot choose it. */
export const DatabaseParameter = z.strictObject({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "Use lower case, digits and underscores."),
  type: z.enum(["text", "number", "boolean", "date"]).default("text"),
  description: z.string().trim().max(300).default(""),
  endUser: z.string().trim().min(1).max(100).optional(),
});
export type DatabaseParameter = z.infer<typeof DatabaseParameter>;

export type DatabaseValue = string | number | boolean | null;

export type QueryProblem =
  | "empty"
  | "not_a_read"
  | "several_statements"
  | "unfinished"
  | "bad_json"
  | "bad_shape"
  | "operator_not_allowed";

export class DatabaseQueryError extends Error {
  readonly problem: QueryProblem;
  constructor(problem: QueryProblem, message: string) {
    super(message);
    this.name = "DatabaseQueryError";
    this.problem = problem;
  }
}

const problem = (code: QueryProblem, message: string) => new DatabaseQueryError(code, message);

type Piece = { kind: "text"; text: string } | { kind: "value"; name: string };

/** Words that start a change. A name spelled like one can still be used in quotes. */
const CHANGES = new Set(
  "insert update delete merge drop alter create truncate grant revoke exec execute call copy load lock".split(" "),
);

/**
 * Splits a SQL query at its `:name` values, reading past strings, quoted names and comments, where a
 * colon or a semicolon means nothing.
 */
function readSql(sql: string, engine: SqlEngine): Piece[] {
  const pieces: Piece[] = [];
  let text = "";
  let first = "";
  let ended = false;
  let i = 0;
  const skipTo = (end: number, what: string) => {
    if (end < 0) throw problem("unfinished", `Close the ${what} in the query.`);
    text += sql.slice(i, end);
    i = end;
  };
  /** The position after a quoted part; the quote doubled inside is a quote, not the end. */
  const afterQuote = (close: string, backslash: boolean): number => {
    for (let at = i + 1; at < sql.length; at++) {
      if (backslash && sql[at] === "\\") at++;
      else if (sql[at] === close) {
        if (sql[at + 1] === close) at++;
        else return at + 1;
      }
    }
    return -1;
  };
  const lineEnd = () => {
    const at = sql.indexOf("\n", i);
    return at < 0 ? sql.length : at;
  };
  while (i < sql.length) {
    const ch = sql[i] as string;
    const next = sql[i + 1];
    if (ch === "-" && next === "-") skipTo(lineEnd(), "comment");
    else if (ch === "#" && engine === "mysql") skipTo(lineEnd(), "comment");
    else if (ch === "/" && next === "*") {
      const at = sql.indexOf("*/", i + 2);
      skipTo(at < 0 ? -1 : at + 2, "comment");
    } else if (/\s/.test(ch)) {
      text += ch;
      i++;
    } else if (ended) throw problem("several_statements", "Write one query. Remove what comes after the semicolon.");
    else if (ch === ";") {
      ended = true;
      i++;
    } else if (ch === "'") {
      const escaped = engine === "mysql" || (engine === "postgres" && /(^|[^A-Za-z0-9_])[eE]$/.test(text));
      skipTo(afterQuote("'", escaped), "text in quotes");
    } else if (ch === '"') skipTo(afterQuote('"', engine === "mysql"), "name in quotes");
    else if (ch === "`" && engine === "mysql") skipTo(afterQuote("`", false), "name in quotes");
    else if (ch === "[" && engine === "sqlserver") skipTo(afterQuote("]", false), "name in brackets");
    else if (ch === "$" && engine === "postgres" && /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.test(sql.slice(i, i + 70))) {
      const tag = sql.slice(i, sql.indexOf("$", i + 1) + 1);
      const at = sql.indexOf(tag, i + tag.length);
      skipTo(at < 0 ? -1 : at + tag.length, "text in quotes");
    } else if (ch === ":" && next === ":") {
      text += "::";
      i += 2;
    } else if (ch === ":" && next !== undefined && /[A-Za-z_]/.test(next)) {
      const name = /^[A-Za-z0-9_]+/.exec(sql.slice(i + 1))?.[0] ?? "";
      pieces.push({ kind: "text", text }, { kind: "value", name });
      text = "";
      i += name.length + 1;
    } else if (/[\p{L}_]/u.test(ch)) {
      const word = /^[\p{L}\p{N}_$]+/u.exec(sql.slice(i))?.[0] ?? ch;
      const lower = word.toLowerCase();
      first ||= lower;
      const qualified = /\.\s*$/.test(text);
      const called = /^\s*\(/.test(sql.slice(i + word.length));
      if (!qualified && (lower === "into" || (CHANGES.has(lower) && !called)))
        throw problem(
          "not_a_read",
          `The query can only read. Remove ${word.toUpperCase()}, or quote it if it is a name.`,
        );
      text += word;
      i += word.length;
    } else {
      first ||= ch === "(" ? "" : ch;
      text += ch;
      i++;
    }
  }
  if (first === "") throw problem("empty", "Write a query.");
  if (first !== "select" && first !== "with") throw problem("not_a_read", "Start the query with SELECT.");
  pieces.push({ kind: "text", text });
  return pieces;
}

/** A query ready for its driver: the placeholders in the engine's own form, and which value each takes. */
export interface CompiledSql {
  text: string;
  /** Value names in placeholder order. Postgres and SQL Server use a repeated name once. */
  names: string[];
}

export function compileSql(sql: string, engine: SqlEngine): CompiledSql {
  const names: string[] = [];
  let text = "";
  for (const p of readSql(sql, engine)) {
    if (p.kind === "text") text += p.text;
    else if (engine === "mysql") {
      names.push(p.name);
      text += "?";
    } else {
      let at = names.indexOf(p.name);
      if (at < 0) at = names.push(p.name) - 1;
      text += engine === "postgres" ? `$${at + 1}` : `@${p.name}`;
    }
  }
  return { text: text.trim(), names };
}

const MongoQuery = z.strictObject({
  collection: z
    .string()
    .min(1)
    .max(120)
    .regex(/^(?!system\.)[^$\0]+$/, "Use a collection's name."),
  filter: z.record(z.string(), z.unknown()).default({}),
  projection: z.record(z.string(), z.union([z.literal(0), z.literal(1), z.boolean()])).optional(),
  sort: z.record(z.string(), z.union([z.literal(1), z.literal(-1)])).optional(),
});
export type MongoQuery = z.infer<typeof MongoQuery>;

/** Filters only compare. Anything that runs code or reads another collection is left out. */
const MONGO_OPERATORS = new Set(
  "$eq $ne $gt $gte $lt $lte $in $nin $and $or $nor $not $exists $regex $options $elemMatch $size $all $type $oid $date".split(
    " ",
  ),
);

const VALUE = /^:([A-Za-z_][A-Za-z0-9_]*)$/;

/** Walks a filter, replacing each text that is exactly `:name`; `inRegex` says the value becomes a pattern. */
function walk(value: unknown, onValue: (name: string, inRegex: boolean) => unknown, inRegex = false): unknown {
  if (typeof value === "string") {
    const name = VALUE.exec(value)?.[1];
    return name === undefined ? value : onValue(name, inRegex);
  }
  if (Array.isArray(value)) return value.map((v) => walk(v, onValue, inRegex));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => {
      if (key.startsWith("$") && !MONGO_OPERATORS.has(key))
        throw problem("operator_not_allowed", `${key} is not available in a lookup. Use comparisons only.`);
      return [key, walk(v, onValue, key === "$regex")];
    }),
  );
}

function readMongo(text: string): MongoQuery {
  if (text.trim() === "") throw problem("empty", "Write a query.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw problem(
      "bad_json",
      'Write the query as JSON, such as {"collection": "orders", "filter": {"phone": ":phone"}}.',
    );
  }
  const parsed = MongoQuery.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw problem(
      "bad_shape",
      `Check ${issue?.path.join(".") || "the query"}: use collection, filter, projection and sort.`,
    );
  }
  return parsed.data;
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Fills a MongoDB query. A value stays a plain text, number or date: it cannot bring an operator with
 * it, and inside `$regex` its special characters are taken literally.
 */
export function compileMongo(text: string, values: Readonly<Record<string, DatabaseValue>>): MongoQuery {
  const query = readMongo(text);
  const filter = walk(query.filter, (name, inRegex) => {
    const value = values[name] ?? null;
    return inRegex ? escapeRegex(String(value ?? "")) : value;
  });
  return { ...query, filter: filter as Record<string, unknown> };
}

/** The values a query names, each once, in order. Throws `DatabaseQueryError` when it is not one read. */
export function queryValues(text: string, engine: DatabaseEngine): string[] {
  const names = new Set<string>();
  if (engine === "mongodb") walk(readMongo(text).filter, (name) => void names.add(name));
  else for (const p of readSql(text, engine)) if (p.kind === "value") names.add(p.name);
  return [...names];
}

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const latinDigits = (value: string) => value.replace(ARABIC_DIGITS, (d) => String((d.codePointAt(0) ?? 0) & 0xf));

/**
 * A value as the query's type wants it, or undefined when it does not fit. A number, a phone or a
 * code typed with Arabic digits becomes Latin digits, which is how systems store them; other text is
 * left exactly as written.
 */
export function databaseValue(type: DatabaseParameter["type"], raw: unknown): DatabaseValue | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") return undefined;
  const text = String(raw).trim();
  switch (type) {
    case "boolean":
      return typeof raw === "boolean" ? raw : text === "true" ? true : text === "false" ? false : undefined;
    case "number": {
      const n = Number(latinDigits(text).replace(/٫/g, "."));
      return text !== "" && Number.isFinite(n) ? n : undefined;
    }
    case "date": {
      const date = latinDigits(text);
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toJSON()?.startsWith(date)
        ? date
        : undefined;
    }
    case "text":
      return text === "" || text.length > 500 ? undefined : /\p{L}/u.test(text) ? text : latinDigits(text);
  }
}
