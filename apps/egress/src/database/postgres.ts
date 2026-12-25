// biome-ignore lint/style/noRestrictedImports: the rule guards our own database; this reads a customer's.
import pg from "pg";
import { APP_NAME, type Driver, Failure, TABLE_LIMIT, tlsOf } from "./driver.ts";

const TABLES = `select case when table_schema = 'public' then table_name else table_schema || '.' || table_name end,
    column_name, data_type
  from information_schema.columns where table_schema not in ('pg_catalog', 'information_schema')
  order by table_schema, table_name, ordinal_position limit ${TABLE_LIMIT}`;

const BOOLEAN = 16;
const NUMBERS = new Set([20, 21, 23, 700, 701, 1700]);
/** Dates stay as the server writes them: turning them into our time zone would move the day. */
const types = {
  getTypeParser: (oid: number) => (value: string) =>
    oid === BOOLEAN ? value === "t" : NUMBERS.has(oid) && Math.abs(Number(value)) < 2 ** 53 ? Number(value) : value,
};

const LOGIN = new Set(["28P01", "28000", "3D000"]);
const CANCELLED = "57014";
const codeOf = (error: unknown) => (error as { code?: string }).code ?? "";

export const postgres: Driver = async (target, ask, sink) => {
  const client = new pg.Client({
    host: target.address.host,
    port: target.address.port,
    user: target.username,
    password: target.password,
    database: target.database,
    ssl: { ...tlsOf(target), servername: target.serverName },
    connectionTimeoutMillis: target.timeoutMs,
    application_name: APP_NAME,
  });
  client.on("error", () => undefined);
  await client.connect().catch((error: unknown) => {
    throw LOGIN.has(codeOf(error)) ? new Failure("login", error) : error;
  });
  sink.signedIn();
  const leave = () => client.end();
  if (ask.kind !== "sql" && ask.kind !== "tables") return leave;

  await client.query("begin transaction read only");
  await client.query(`set local statement_timeout = ${Math.ceil(target.timeoutMs)}`);
  const text = ask.kind === "tables" ? TABLES : ask.text;
  const values = ask.kind === "sql" ? ask.names.map((n) => ask.values[n] ?? null) : [];
  await new Promise<void>((resolve, reject) => {
    // The extended protocol takes one statement only, whatever the text says.
    const query = new pg.Query({ text, values, rowMode: "array", queryMode: "extended", types } as never);
    let named = false;
    const name = (result?: { fields: { name: string }[] }) => {
      if (!named && result) sink.columns(result.fields.map((f) => f.name));
      named = true;
    };
    query.on("row", (row, result) => {
      name(result as never);
      if (!sink.row(row as unknown as unknown[])) resolve();
    });
    query.on("end", (result) => {
      name(result as never);
      resolve();
    });
    query.on("error", (error) => reject(codeOf(error) === CANCELLED ? new Failure("timeout", error) : error));
    client.query(query as never);
  });
  return leave;
};
