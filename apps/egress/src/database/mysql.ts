import { connect } from "node:net";
import { type Connection, createConnection } from "mysql2";
import { APP_NAME, type Driver, Failure, TABLE_LIMIT, tlsOf } from "./driver.ts";

const TABLES = `select table_name, column_name, column_type from information_schema.columns
  where table_schema = database() order by table_name, ordinal_position limit ${TABLE_LIMIT}`;

const LOGIN = new Set(["ER_ACCESS_DENIED_ERROR", "ER_DBACCESS_DENIED_ERROR", "ER_BAD_DB_ERROR"]);
const SLOW = new Set(["ER_QUERY_TIMEOUT", "ER_STATEMENT_TIMEOUT", "ER_QUERY_INTERRUPTED"]);

const run = (db: Connection, sql: string) =>
  new Promise<void>((resolve, reject) => {
    db.query(sql, (error) => (error ? reject(error) : resolve()));
  });

export const mysql: Driver = async (target, ask, sink) => {
  const { ca, minVersion, rejectUnauthorized } = tlsOf(target);
  const db = createConnection({
    // The name is for the certificate only; the socket goes to the address that was checked.
    host: target.serverName,
    stream: () => connect(target.address),
    user: target.username,
    password: target.password,
    database: target.database,
    ssl: { minVersion, rejectUnauthorized, verifyIdentity: !target.certificate, ...(ca ? { ca } : {}) } as never,
    connectTimeout: target.timeoutMs,
    connectAttributes: { program_name: APP_NAME },
    // The server may otherwise ask the client for one of its files.
    flags: ["-LOCAL_FILES"],
    multipleStatements: false,
    dateStrings: true,
    supportBigNumbers: true,
    // The driver would otherwise write its row readers as code and run them.
    disableEval: true,
  });
  db.on("error", () => undefined);
  await new Promise<void>((resolve, reject) => {
    db.connect((error) => {
      const code = error?.code ?? "";
      if (!error) resolve();
      else if (LOGIN.has(code)) reject(new Failure("login", error));
      else reject(code === "HANDSHAKE_NO_SSL_SUPPORT" ? new Failure("tls", error) : error);
    });
  });
  sink.signedIn();
  const leave = () => db.end();
  if (ask.kind !== "sql" && ask.kind !== "tables") return leave;

  // MySQL and MariaDB name the same limit differently, and count it in different units.
  await run(db, `set session max_execution_time = ${Math.ceil(target.timeoutMs)}`).catch(() =>
    run(db, `set session max_statement_time = ${Math.ceil(target.timeoutMs / 1000)}`),
  );
  await run(db, "start transaction read only");
  const sql = ask.kind === "tables" ? TABLES : ask.text;
  const values = ask.kind === "sql" ? ask.names.map((n) => ask.values[n] ?? null) : [];
  await new Promise<void>((resolve, reject) => {
    const query = db.execute({ sql, values: values as never, rowsAsArray: true });
    query.on("fields", (fields: { name: string }[] | undefined) => sink.columns((fields ?? []).map((f) => f.name)));
    query.on("result", (row: unknown) => {
      if (Array.isArray(row) && !sink.row(row)) resolve();
    });
    query.on("end", () => resolve());
    query.on("error", (error: { code?: string }) =>
      reject(SLOW.has(error.code ?? "") ? new Failure("timeout", error) : error),
    );
  });
  return leave;
};
