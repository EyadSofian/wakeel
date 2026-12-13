/**
 * The HTTP client for `/v1/admin/*`.
 *
 * Same-origin by design (ADR-078 §10), so the session cookie is sent without `credentials` games
 * and the browser's `Origin` header is the one the api checks. A mutation carries the CSRF token
 * the session response hands out, exactly as the Studio does.
 *
 * Nothing here decides access. A 403 is the server's answer and the screens render it; there is no
 * client-side permission check that could be edited into a yes.
 */

/** A problem document, as every api error is (architecture §9.1). */
export interface Problem {
  type: string;
  title: string;
  status: number;
  code: string;
  fix: string;
  requestId?: string;
}

export class ApiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.title);
    this.name = "ApiError";
    this.problem = problem;
  }
}

/** A failure that never reached the api: offline, DNS, a proxy. Not a problem document. */
const transportProblem = (status: number): Problem => ({
  type: "urn:wakeelk:error:unreachable",
  title: "The server could not be reached",
  status,
  code: "unreachable",
  fix: "Check your connection and try again.",
});

/*
 * The header name the api reads, spelled here rather than imported.
 *
 * Its constant lives in @wakeel/auth, which is a server package: pulling it into a browser bundle
 * to share four words would drag better-auth with it. The Studio spells it the same way, and the
 * api rejects a mutation without it, so a typo cannot pass unnoticed.
 */
const CSRF_HEADER = "x-csrf-token";

let csrfToken: string | undefined;

/** Remembers the CSRF token from the session response, for later mutations. */
export function rememberCsrf(token: string | undefined): void {
  csrfToken = token;
}

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return undefined;
  const text = await res.text();
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    // An HTML body here means something other than the api answered — a proxy, or the SPA
    // fallback. Reporting it as a problem is more honest than a JSON parse error.
    throw new ApiError(transportProblem(res.status));
  }
}

/** A document revision for `If-Match` (architecture §3): mutable documents refuse a stale edit. */
export interface Conditional {
  ifMatch?: number;
}

async function request<T>(method: string, path: string, body?: unknown, conditional: Conditional = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (method !== "GET" && csrfToken !== undefined) headers[CSRF_HEADER] = csrfToken;
  if (conditional.ifMatch !== undefined) headers["if-match"] = `"${conditional.ifMatch}"`;

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(transportProblem(0));
  }

  const payload = await parse(res);
  if (!res.ok) {
    const problem = payload as Partial<Problem> | undefined;
    throw new ApiError({
      type: problem?.type ?? "urn:wakeelk:error:unknown",
      title: problem?.title ?? "Something went wrong",
      status: res.status,
      code: problem?.code ?? "unknown",
      fix: problem?.fix ?? "Try again.",
      ...(problem?.requestId === undefined ? {} : { requestId: problem.requestId }),
    });
  }
  return payload as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown, conditional?: Conditional) => request<T>("POST", path, body, conditional),
  put: <T>(path: string, body: unknown, conditional?: Conditional) => request<T>("PUT", path, body, conditional),
  del: <T>(path: string, conditional?: Conditional) => request<T>("DELETE", path, undefined, conditional),
};

/** True when this error is the api refusing for a reason the interface should handle specially. */
export const isCode = (error: unknown, ...codes: string[]): boolean =>
  error instanceof ApiError && codes.includes(error.problem.code);
