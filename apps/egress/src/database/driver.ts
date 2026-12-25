/**
 * What the thread that talks to a customer's database shares with the rest of the service (ADR-137
 * §2). Files in this folder are loaded by a bare thread, so they import with their extension and
 * never a workspace package.
 */

export type Cell = string | number | boolean | null;

/** The server as a driver may see it: an address that was already checked, and the name to verify. */
export interface Target {
  engine: "postgres" | "mysql" | "sqlserver" | "mongodb";
  /** Where to dial. Never the customer's text. */
  address: { host: string; port: number };
  /** The name the certificate must match, unless `certificate` is given. */
  serverName: string;
  /** The customer's own certificate authority. */
  certificate?: string;
  /** Test seam: extra public authorities. */
  trusted?: string[];
  database: string;
  username: string;
  password: string;
  timeoutMs: number;
}

/** The query is already checked and compiled; the thread only binds and runs it. */
export type Ask =
  | { kind: "check" }
  | { kind: "tables" }
  | { kind: "sql"; text: string; names: string[]; values: Record<string, Cell> }
  | {
      kind: "find";
      collection: string;
      filter: Record<string, unknown>;
      projection?: Record<string, unknown>;
      sort?: Record<string, unknown>;
    };

/** Takes rows until it has enough; `row` answers whether it wants another. */
export interface Sink {
  signedIn(): void;
  columns(names: string[]): void;
  row(cells: unknown[]): boolean;
}

/** Signs in, asks and gives every row to the sink. Resolves with how to say goodbye. */
export type Driver = (target: Target, ask: Ask, sink: Sink) => Promise<() => unknown>;

export type FailureReason = "login" | "tls" | "timeout" | "unreachable" | "query";

export interface Job {
  target: Target;
  ask: Ask;
  maxRows: number;
  maxBytes: number;
  /** Characters kept of one cell. */
  maxCell: number;
}

export type Report =
  | { type: "signed_in" }
  | { type: "result"; columns: string[]; rows: Cell[][]; more: boolean }
  | { type: "failure"; reason: FailureReason; message: string };

/** Why a driver stopped, when the driver knows better than its error code says. */
export class Failure extends Error {
  readonly reason: FailureReason;
  constructor(reason: FailureReason, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.reason = reason;
  }
}

/**
 * Certificates are always checked. With a pasted authority the name is not compared (as with
 * `sslmode=verify-ca`): only that authority can have signed the certificate, and small servers rarely
 * carry their public name in it.
 */
export function tlsOf(target: Target) {
  const ca = target.certificate ? [target.certificate] : target.trusted;
  return {
    minVersion: "TLSv1.2" as const,
    rejectUnauthorized: true,
    ...(ca ? { ca } : {}),
    ...(target.certificate ? { checkServerIdentity: () => undefined } : {}),
  };
}

/** Columns listed for the builder. Past this a database is looked up by name in its own tool. */
export const TABLE_LIMIT = 3_000;

export const APP_NAME = "wakeelk";
