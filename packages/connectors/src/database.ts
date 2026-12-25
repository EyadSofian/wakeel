import {
  AppError,
  type DatabaseConnectionRequest,
  DatabaseParameter,
  DatabaseQueryError,
  DatabaseRows,
  type DatabaseValue,
  databaseValue,
  ERRORS,
  type ErrorCode,
  type Json,
  Problem,
  parseConnectorFixed,
  queryValues,
} from "@wakeel/contracts";
import { z } from "zod";

/** The customer's database server, as the gateway needs it (ADR-137 §1). */
export type DatabaseServer = Omit<DatabaseConnectionRequest, "provider" | "name">;

export interface DatabaseAsk {
  /** Neither a query nor tables: only sign in and leave. */
  query?: { text: string; values: Record<string, DatabaseValue> };
  tables?: boolean;
  maxRows?: number;
  maxBytes?: number;
  /** Characters kept of one cell. */
  maxCell?: number;
  timeoutMs?: number;
}

/** Reads through `apps/egress` (CLAUDE.md §9), the only service that may connect. */
export type DatabasePort = (server: DatabaseServer, ask?: DatabaseAsk, signal?: AbortSignal) => Promise<DatabaseRows>;

/** What the gateway may answer that a caller can act on. Anything else is "could not be reached". */
const KNOWN: ReadonlySet<string> = new Set([
  "rate_limited",
  "database_login_rejected",
  "database_query_refused",
  "database_query_failed",
  "database_timeout",
]);

export const databaseServer = ({ provider: _, name: __, ...server }: DatabaseConnectionRequest): DatabaseServer =>
  server;

export function egressDatabasePort(options: {
  egressUrl: string;
  egressToken: string;
  workspaceId: string;
  fetchImpl?: typeof fetch;
}): DatabasePort {
  const doFetch = options.fetchImpl ?? fetch;
  return async (server, ask = {}, signal) => {
    const unreachable = (detail?: string, cause?: unknown) =>
      new AppError("integration_unreachable", { provider: "The database" }, { ...(detail ? { detail } : {}), cause });
    // A little longer than the gateway's own limit, so its answer is what the caller sees.
    const deadline = AbortSignal.timeout((ask.timeoutMs ?? 10_000) + 5_000);
    let response: Response;
    try {
      response = await doFetch(new URL("/v1/query", options.egressUrl), {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.egressToken}` },
        body: JSON.stringify({ workspaceId: options.workspaceId, server, ...ask }),
        signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
    } catch (cause) {
      signal?.throwIfAborted();
      throw unreachable(undefined, cause);
    }
    const body: unknown = await response.json().catch(() => undefined);
    if (response.status === 200) {
      const rows = DatabaseRows.safeParse(body);
      if (rows.success) return rows.data;
      throw unreachable();
    }
    const problem = Problem.safeParse(body);
    const code = problem.success && problem.data.code in ERRORS ? (problem.data.code as ErrorCode) : undefined;
    if (problem.success && code && KNOWN.has(code))
      throw new AppError(code, { retryAfter: 5 }, problem.data.detail ? { detail: problem.data.detail } : {});
    if (code === "fetch_blocked")
      throw unreachable("The server's address is private. Use one that can be reached from the internet.");
    if (problem.success && problem.data.title.includes("certificate"))
      throw unreachable(
        "Its certificate was not accepted, or it does not offer a secure connection. If it uses its own certificate, paste it in the form.",
      );
    throw unreachable("Check the address and the port, and that the server's firewall lets our server in.");
  };
}

/** A builder's lookup with its values worked out: ready to send, whoever filled them. */
export interface PreparedLookup {
  text: string;
  values: Record<string, DatabaseValue>;
}

/**
 * Fills a lookup's values (ADR-137 §3). A parameter tied to the customer's record takes its value
 * from there and from nowhere else: what the model sends under that name is ignored.
 */
export function prepareLookup(
  engine: DatabaseServer["engine"],
  { query, parameters }: { query: string; parameters: readonly DatabaseParameter[] },
  given: Readonly<Record<string, unknown>>,
  customer: Readonly<Record<string, unknown>> | undefined,
): PreparedLookup {
  let names: string[];
  try {
    names = queryValues(query, engine);
  } catch (error) {
    if (error instanceof DatabaseQueryError)
      throw new AppError("database_query_refused", {}, { detail: error.message, cause: error });
    throw error;
  }
  const values: Record<string, DatabaseValue> = {};
  for (const name of names) {
    const parameter = parameters.find((p) => p.name === name);
    if (!parameter)
      throw new AppError("database_query_refused", {}, { detail: `The query uses :${name}, which is not set up.` });
    const value = databaseValue(
      parameter.type,
      parameter.endUser === undefined ? given[name] : customer?.[parameter.endUser],
    );
    if (value === undefined) {
      if (parameter.endUser !== undefined)
        throw new AppError("database_customer_value_missing", { key: parameter.endUser });
      throw new AppError("validation_failed", {}, { detail: `${name} must be ${EXPECTED[parameter.type]}.` });
    }
    values[name] = value;
  }
  return { text: query, values };
}

const EXPECTED: Record<DatabaseParameter["type"], string> = {
  text: "a text of up to 500 characters",
  number: "a number",
  boolean: "true or false",
  date: "a date as YYYY-MM-DD",
};

const LookupFixed = z.object({
  query: z.string(),
  parameters: z.array(DatabaseParameter),
  limit: z.number().int(),
});

/** The card's pinned query, parsed. The model never sees it. */
export function lookupOf(fixed: Record<string, Json>): z.infer<typeof LookupFixed> {
  const parsed = parseConnectorFixed("database", "query_database", fixed);
  if (!parsed.success) throw new AppError("validation_failed", {}, { detail: "Check the query on the tool." });
  return LookupFixed.parse(parsed.data);
}

/** Rows as objects, which a model reads more reliably than columns and cells apart. */
export function rowsForModel({ columns, rows, more }: DatabaseRows): Json {
  const seen = new Map<string, number>();
  const names = columns.map((column) => {
    const n = (seen.get(column) ?? 0) + 1;
    seen.set(column, n);
    return n === 1 ? column || "value" : `${column}_${n}`;
  });
  return {
    found: rows.length,
    rows: rows.map((row) => Object.fromEntries(names.map((name, i) => [name, row[i] ?? null]))),
    ...(more ? { more: true } : {}),
  };
}
