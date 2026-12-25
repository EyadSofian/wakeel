import { connect } from "node:net";
import { Connection, Request, TYPES } from "tedious";
import { APP_NAME, type Cell, type Driver, Failure, TABLE_LIMIT, tlsOf } from "./driver.ts";

const TABLES = `select top ${TABLE_LIMIT} case when table_schema = 'dbo' then table_name else table_schema + '.' + table_name end,
    column_name, data_type from information_schema.columns order by table_schema, table_name, ordinal_position`;

function typeOf(value: Cell) {
  if (typeof value === "number") return Number.isSafeInteger(value) ? TYPES.BigInt : TYPES.Float;
  return typeof value === "boolean" ? TYPES.Bit : TYPES.NVarChar;
}

const codeOf = (error: unknown) => (error as { code?: string }).code ?? "";

/**
 * SQL Server has no read-only transaction. The query was checked to be one SELECT, and the transaction
 * is never committed, so nothing it might change is kept.
 */
export const sqlserver: Driver = async (target, ask, sink) => {
  const { ca, minVersion } = tlsOf(target);
  const db = new Connection({
    server: target.serverName,
    authentication: { type: "default", options: { userName: target.username, password: target.password } },
    options: {
      database: target.database,
      port: target.address.port,
      encrypt: true,
      trustServerCertificate: false,
      cryptoCredentialsDetails: { minVersion, ...(ca ? { ca } : {}) },
      // Every connection goes to the checked address, also when the server answers with another one.
      connector: async () => connect(target.address),
      connectTimeout: target.timeoutMs,
      requestTimeout: target.timeoutMs,
      readOnlyIntent: true,
      appName: APP_NAME,
    },
  });
  db.on("error", () => undefined);
  await new Promise<void>((resolve, reject) => {
    db.connect((error) => {
      const code = codeOf(error ?? {});
      if (!error) resolve();
      else if (code === "ELOGIN") reject(new Failure("login", error));
      else reject(code === "EENCRYPT" ? new Failure("tls", error) : error);
    });
  });
  sink.signedIn();
  const leave = () => db.close();
  if (ask.kind !== "sql" && ask.kind !== "tables") return leave;

  await new Promise<void>((resolve, reject) => {
    db.beginTransaction((error) => (error ? reject(error) : resolve()));
  });
  await new Promise<void>((resolve, reject) => {
    const request = new Request(ask.kind === "tables" ? TABLES : ask.text, (error) => {
      if (!error) resolve();
      else reject(codeOf(error) === "ETIMEOUT" ? new Failure("timeout", error) : error);
    });
    if (ask.kind === "sql")
      for (const name of ask.names) {
        const value = ask.values[name] ?? null;
        request.addParameter(name, typeOf(value), value);
      }
    request.on("columnMetadata", (columns) => sink.columns((columns as { colName: string }[]).map((c) => c.colName)));
    request.on("row", (columns: { value: unknown }[]) => {
      if (!sink.row(columns.map((c) => c.value))) resolve();
    });
    db.execSql(request);
  });
  return leave;
};
