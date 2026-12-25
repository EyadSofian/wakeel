import type { ErrorCode, Problem } from "@wakeel/contracts/browser";

/**
 * The web apps' one way to call the api (ADR-102 §3; ADR-012). The Studio and the Back Office are
 * served from the same origin (ADR-078 §10), so requests carry the session cookie, and every
 * mutation carries the CSRF token the session response hands out. A failure becomes an `ApiError`
 * holding a problem document, whose title and fix the screens show as they are.
 *
 * Nothing here decides access: a 403 is the server's answer, and the screens render it.
 */

export type { Problem };

export class ApiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.title);
    this.name = "ApiError";
    this.problem = problem;
  }
  get code(): ErrorCode {
    return this.problem.code;
  }
}

/*
 * The header name the api reads, spelled here rather than imported: its constant lives in
 * @wakeel/auth, a server package that would drag better-auth into the browser. The api refuses a
 * mutation without it, so a typo cannot pass unnoticed.
 */
const CSRF_HEADER = "x-csrf-token";

let csrfToken: string | undefined;

/** Set from every session response; cleared on sign-out. */
export function setCsrfToken(token: string | undefined): void {
  csrfToken = token;
}

/** The CSRF header for a mutation made outside `api()` (the emulator's streamed requests). */
export function csrfHeaders(): Record<string, string> {
  return csrfToken === undefined ? {} : { [CSRF_HEADER]: csrfToken };
}

/**
 * A request path with every interpolated value percent-encoded as one segment:
 * `` apiPath`/v1/admin/users/${id}/suspend` ``. An id comes from a URL or a response, so it is
 * text, not path: without encoding, `../admins` or `x?y` would change which route is called.
 */
export function apiPath(literals: TemplateStringsArray, ...values: (string | number)[]): string {
  return literals.reduce(
    (path, literal, i) => path + literal + (i < values.length ? encodeURIComponent(String(values[i])) : ""),
    "",
  );
}

/** An `If-Match` header for a document revision (architecture §3): a stale edit is refused. */
export function ifMatch(revision: number | string): Record<string, string> {
  return { "if-match": typeof revision === "number" ? `"${revision}"` : revision };
}

/**
 * A failure that never reached the api (offline, DNS, a proxy). Status 0 says so; screens that
 * want their own words for it check `isUnreachable` and use their message catalogue.
 */
export function networkProblem(): Problem {
  return {
    type: "about:blank",
    title: "The server could not be reached",
    status: 0,
    code: "internal_error",
    fix: "Check your connection and try again.",
    requestId: "",
  };
}

/** True when the request never got an answer from the api. */
export function isUnreachable(error: unknown): boolean {
  return error instanceof ApiError && error.problem.status === 0;
}

/** True when the api refused for one of these reasons; the screens handle some specially. */
export function isCode(error: unknown, ...codes: ErrorCode[]): boolean {
  return error instanceof ApiError && codes.includes(error.problem.code);
}

/** Field errors from a problem, by path, for forms. */
export function fieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError)) return {};
  const out: Record<string, string> = {};
  for (const e of error.problem.errors ?? []) if (out[e.path] === undefined) out[e.path] = e.message;
  return out;
}

/** The code a bare status means when no problem document came with it. */
const STATUS_CODE: Partial<Record<number, ErrorCode>> = { 401: "unauthenticated", 403: "forbidden", 404: "not_found" };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * The problem document in a failed response, with the HTTP status as the authority.
 *
 * Read field by field rather than through the contracts' zod schema, deliberately: the shells of
 * both apps use this on their first screen, and parsing with the schema brought zod (25 KB gzip)
 * onto it (ADR-102 §2). The api writes these documents from the same schema; what this guards
 * against is something else answering — a proxy's HTML, a gateway's JSON — and for that, keeping
 * the status and showing a generic sentence is the honest result.
 */
export function problemFrom(status: number, body: unknown): Problem {
  const doc = isRecord(body) ? body : {};
  const errors = Array.isArray(doc["errors"])
    ? doc["errors"].filter(
        (e): e is { path: string; code: string; message: string } =>
          isRecord(e) &&
          typeof e["path"] === "string" &&
          typeof e["code"] === "string" &&
          typeof e["message"] === "string",
      )
    : undefined;
  return {
    type: text(doc["type"]) ?? "about:blank",
    title: text(doc["title"]) ?? "Something went wrong",
    status,
    code: (text(doc["code"]) as ErrorCode | undefined) ?? STATUS_CODE[status] ?? "internal_error",
    fix: text(doc["fix"]) ?? "Try again. If it continues, reload the page.",
    requestId: text(doc["requestId"]) ?? "",
    ...(text(doc["detail"]) === undefined ? {} : { detail: text(doc["detail"]) as string }),
    ...(errors === undefined ? {} : { errors }),
    // What a refusal names (a deal's missing stage requirements): kept so screens can list it.
    ...(isRecord(doc["params"])
      ? {
          params: Object.fromEntries(
            Object.entries(doc["params"]).filter((e): e is [string, string] => typeof e[1] === "string"),
          ),
        }
      : {}),
    ...(isRecord(doc["current"]) && typeof doc["current"]["rev"] === "number"
      ? { current: { rev: doc["current"]["rev"], doc: doc["current"]["doc"] } }
      : {}),
  };
}

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/**
 * Calls the api. `headers` adds to the defaults (`ifMatch(rev)` for a conditional write). A 204, or
 * an empty body, resolves to `undefined`.
 */
export async function api<T>(
  method: Method,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const sent: Record<string, string> = { ...headers };
  if (body !== undefined) sent["content-type"] = "application/json";
  if (method !== "GET" && csrfToken !== undefined) sent[CSRF_HEADER] = csrfToken;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: sent,
      credentials: "same-origin",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(networkProblem());
  }
  const raw = res.status === 204 ? "" : await res.text();
  let payload: unknown;
  try {
    payload = raw === "" ? undefined : JSON.parse(raw);
  } catch {
    // An HTML body means something other than the api answered: a proxy, or the SPA fallback.
    throw new ApiError(problemFrom(res.status, undefined));
  }
  if (!res.ok) throw new ApiError(problemFrom(res.status, payload));
  return payload as T;
}
