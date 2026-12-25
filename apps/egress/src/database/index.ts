import { isIP } from "node:net";
import { Worker } from "node:worker_threads";
import { AppError, compileMongo, compileSql, DatabaseQueryError, type DatabaseRows } from "@wakeel/contracts";
import { checkAddress } from "../address-policy";
import { type FetchDeps, pinHost } from "../fetch";
import type { QueryRequest } from "../protocol";
import type { Ask, FailureReason, Job, Report } from "./driver.ts";

/** What the service logs about a lookup. Never the query, a value, a row, a username or a password. */
export interface QueryLog {
  engine: string;
  host: string;
  range?: string;
  rows?: number;
}

/** Threads at once in this process. Each holds a driver and at most one answer. */
const MAX_THREADS = 24;
const THREAD_HEAP_MB = 192;
/** The database's own time limit should speak first; this ends a server that says nothing. */
const GRACE_MS = 1_000;
/** How long a finished thread may take to say goodbye to the server. */
const LEAVE_MS = 500;
/** How many of a cluster's servers are tried before giving up. */
const MAX_SERVERS = 3;

const THREAD = new URL("./thread.ts", import.meta.url);
let threads = 0;

/**
 * Reads from a customer's database (ADR-137 §2, §3). The server's name is resolved and checked once by
 * the policy every other way out uses, and the driver gets that address, never the name to look up
 * again. Encryption is always on.
 *
 * Throws `fetch_blocked`, `fetch_failed`, `rate_limited`, `database_login_rejected`,
 * `database_query_refused`, `database_query_failed` or `database_timeout`.
 */
export async function performQuery(req: QueryRequest, deps: FetchDeps, log: QueryLog): Promise<DatabaseRows> {
  const take = deps.limiter.take(req.workspaceId);
  if (!take.ok) throw new AppError("rate_limited", { retryAfter: take.retryAfterSeconds });
  if (threads >= MAX_THREADS) throw new AppError("rate_limited", { retryAfter: 2 });
  const { server } = req;
  const ask = askOf(req);
  threads++;
  const controller = new AbortController();
  const timer = deps.clock.setTimeout(() => controller.abort(), req.timeoutMs + GRACE_MS);
  try {
    let failure: Extract<Report, { type: "failure" }> | undefined;
    for (const at of await locate(server, deps, controller.signal, log)) {
      const report = await run(
        {
          target: {
            ...at,
            engine: server.engine,
            ...(server.certificate ? { certificate: server.certificate } : {}),
            ...(deps.tls?.ca ? { trusted: deps.tls.ca } : {}),
            database: server.database,
            username: server.username,
            password: server.password,
            timeoutMs: req.timeoutMs,
          },
          ask,
          maxRows: req.maxRows,
          maxBytes: req.maxBytes,
          maxCell: req.maxCell,
        },
        controller.signal,
      );
      if (report.type === "result") {
        log.rows = report.rows.length;
        return { columns: report.columns, rows: report.rows, more: report.more };
      }
      failure = report;
      // A cluster's next server is only worth trying when this one could not be reached at all.
      if (report.reason !== "unreachable" || controller.signal.aborted) break;
    }
    throw toError(failure?.reason ?? "unreachable", failure?.message ?? "", server.host);
  } finally {
    deps.clock.clearTimeout(timer);
    threads--;
  }
}

function askOf(req: QueryRequest): Ask {
  if (!req.query) return { kind: req.tables ? "tables" : "check" };
  const { text, values } = req.query;
  try {
    return req.server.engine === "mongodb"
      ? { kind: "find", ...compileMongo(text, values) }
      : { kind: "sql", ...compileSql(text, req.server.engine), values };
  } catch (error) {
    if (error instanceof DatabaseQueryError)
      throw new AppError("database_query_refused", {}, { detail: error.message, cause: error });
    throw error;
  }
}

/** Runs one job in its own thread and waits for its answer, its death or the deadline. */
function run(job: Job, signal: AbortSignal): Promise<Exclude<Report, { type: "signed_in" }>> {
  return new Promise((resolve) => {
    const thread = new Worker(THREAD, {
      workerData: job,
      // The thread holds no configuration and none of the service's keys.
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: THREAD_HEAP_MB },
    });
    let signedIn = false;
    const finish = (report: Exclude<Report, { type: "signed_in" }>, leaveMs = 0) => {
      signal.removeEventListener("abort", late);
      resolve(report);
      if (leaveMs === 0) return void thread.terminate();
      const end = setTimeout(() => void thread.terminate(), leaveMs);
      thread.once("exit", () => clearTimeout(end));
    };
    const fail = (reason: FailureReason, message = "") => finish({ type: "failure", reason, message });
    const late = () => fail(signedIn ? "timeout" : "unreachable", "timeout");
    if (signal.aborted) return late();
    signal.addEventListener("abort", late, { once: true });
    thread.on("message", (report: Report) => {
      if (report.type === "signed_in") signedIn = true;
      else finish(report, LEAVE_MS);
    });
    // The driver met something it could not read, or the answer did not fit in the thread.
    thread.on("error", () => fail(signedIn ? "query" : "unreachable"));
    thread.on("exit", () => fail("unreachable"));
  });
}

/** The addresses to dial, each checked. A MongoDB cluster's DNS record may only name its own domain. */
async function locate(server: QueryRequest["server"], deps: FetchDeps, signal: AbortSignal, log: QueryLog) {
  const one = async (host: string, port: number) => {
    let address = host;
    if (isIP(host)) {
      const check = checkAddress(host);
      if (!check.allowed) {
        log.range = check.range;
        throw new AppError("fetch_blocked", { host });
      }
    } else address = await pinHost(host, host, deps.resolver, signal, log);
    return { address: deps.dial(address, port), serverName: host };
  };
  if (!server.srv) return [await one(server.host, server.port)];
  const records = await deps.resolver.resolveSrv(`_mongodb._tcp.${server.host}`).catch(() => []);
  const domain = server.host.slice(server.host.indexOf("."));
  const own = records.filter((r) => r.name.toLowerCase().endsWith(domain)).slice(0, MAX_SERVERS);
  if (own.length === 0)
    throw new AppError("fetch_failed", { host: server.host, message: "the cluster's servers could not be found" });
  return Promise.all(own.map((r) => one(r.name.toLowerCase(), r.port)));
}

/** A failure in our words. The database's own sentence is kept only for a query it refused. */
function toError(reason: FailureReason, message: string, host: string): AppError {
  switch (reason) {
    case "login":
      return new AppError("database_login_rejected");
    case "timeout":
      return new AppError("database_timeout");
    case "query":
      return new AppError("database_query_failed", {}, message ? { detail: message } : {});
    case "tls":
      return new AppError("fetch_failed", {
        host,
        message: "its certificate was not accepted, or it does not offer a secure connection",
      });
    case "unreachable":
      return new AppError("fetch_failed", {
        host,
        message: /time(d )?out/i.test(message) ? "it did not answer in time" : "the connection failed",
      });
  }
}
