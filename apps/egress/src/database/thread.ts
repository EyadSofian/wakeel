import { parentPort, workerData } from "node:worker_threads";
import { type Cell, type Driver, Failure, type FailureReason, type Job, type Report } from "./driver.ts";

/**
 * One lookup in one thread. A driver parses whatever a stranger's server sends, and some throw where
 * nothing can catch it. Here that ends this lookup; in the service's own thread it would end the
 * service. The thread gets no environment, and the service stops it at the deadline.
 */

const job = workerData as Job;
const tell = (report: Report) => parentPort?.postMessage(report);

const load: Record<Job["target"]["engine"], () => Promise<Driver>> = {
  postgres: async () => (await import("./postgres.ts")).postgres,
  mysql: async () => (await import("./mysql.ts")).mysql,
  sqlserver: async () => (await import("./sqlserver.ts")).sqlserver,
  mongodb: async () => (await import("./mongodb.ts")).mongodb,
};

function toCell(value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  if (value instanceof Uint8Array) return "[binary]";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return text.length > job.maxCell ? `${text.slice(0, job.maxCell)}…` : text;
}

const CERTIFICATE =
  /SELF_SIGNED|UNABLE_TO|CERT_|ERR_TLS|ERR_SSL|certificate|altnames|does not support SSL|does not support secure|encryption/i;
const CONNECTION =
  /ECONN|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE|ESOCKET|ENOTFOUND|PROTOCOL_CONNECTION_LOST|MongoNetwork|MongoServerSelection|timeout|timed out|terminated unexpectedly/i;

/** Drivers wrap the socket's own error, so the whole chain is read. */
function describe(error: unknown): string {
  const parts: string[] = [];
  for (let e = error, depth = 0; e instanceof Error && depth < 6; depth++, e = e.cause)
    parts.push(e.name, String((e as { code?: unknown }).code ?? ""), e.message);
  return parts.join(" ");
}

let signedIn = false;
function reasonOf(error: unknown): FailureReason {
  if (error instanceof Failure) return error.reason;
  const text = describe(error);
  if (!signedIn && CERTIFICATE.test(text)) return "tls";
  return !signedIn || CONNECTION.test(text) ? "unreachable" : "query";
}

let columns: string[] = [];
const rows: Cell[][] = [];
let bytes = 0;
let more = false;

try {
  const driver = await load[job.target.engine]();
  const leave = await driver(job.target, job.ask, {
    signedIn: () => {
      signedIn = true;
      tell({ type: "signed_in" });
    },
    columns: (names) => {
      columns = names;
    },
    row: (cells) => {
      if (more) return false;
      const row = cells.map(toCell);
      bytes += Buffer.byteLength(JSON.stringify(row));
      more = rows.length >= job.maxRows || bytes > job.maxBytes;
      if (!more) rows.push(row);
      return !more;
    },
  });
  // A MongoDB document may bring a new field late, so earlier rows are filled up to the width.
  tell({ type: "result", columns, rows: rows.map((r) => columns.map((_, i) => r[i] ?? null)), more });
  await leave();
} catch (error) {
  const message = (error instanceof Error ? error.message : "").replaceAll(job.target.password, "[redacted]");
  tell({ type: "failure", reason: reasonOf(error), message: message.replace(/\s+/g, " ").slice(0, 300) });
}
