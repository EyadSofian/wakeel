import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ApiError,
  api,
  apiPath,
  csrfHeaders,
  fieldErrors,
  ifMatch,
  isCode,
  isUnreachable,
  problemFrom,
  setCsrfToken,
} from "../src/api";

/** ADR-102 §3: the one API client both web apps use. `fetch` is a double; nothing leaves the test. */

type Call = { path: string; init: RequestInit };
let calls: Call[];
let respond: () => Response | Promise<Response>;

beforeEach(() => {
  calls = [];
  respond = () => new Response(null, { status: 204 });
  vi.stubGlobal("fetch", (path: string, init: RequestInit) => {
    calls.push({ path, init });
    return Promise.resolve(respond());
  });
  setCsrfToken(undefined);
});

afterEach(() => vi.unstubAllGlobals());

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const headersOf = (call: Call | undefined) => (call?.init.headers ?? {}) as Record<string, string>;

const problem = {
  type: "about:blank",
  title: "Your role does not allow this",
  status: 403,
  code: "forbidden",
  fix: "Ask a workspace admin for access.",
  requestId: "req_1",
};

describe("api", () => {
  test("a GET carries no body, no content type and no CSRF token", async () => {
    setCsrfToken("tok");
    respond = () => json(200, { ok: true });
    await expect(api("GET", "/v1/x")).resolves.toEqual({ ok: true });
    expect(calls[0]?.init.method).toBe("GET");
    expect(calls[0]?.init.body).toBeUndefined();
    expect(headersOf(calls[0])).toEqual({});
    expect(calls[0]?.init.credentials).toBe("same-origin");
  });

  test("a mutation sends JSON and the CSRF token from the session", async () => {
    setCsrfToken("tok");
    await api("POST", "/v1/x", { a: 1 });
    expect(calls[0]?.init.body).toBe('{"a":1}');
    expect(headersOf(calls[0])).toEqual({ "content-type": "application/json", "x-csrf-token": "tok" });
  });

  test("extra headers are added, and If-Match quotes a numeric revision", async () => {
    await api("PUT", "/v1/x", { a: 1 }, ifMatch(7));
    expect(headersOf(calls[0])["if-match"]).toBe('"7"');
    expect(ifMatch('"abc"')).toEqual({ "if-match": '"abc"' });
  });

  test("204 and an empty body resolve to undefined", async () => {
    await expect(api("DELETE", "/v1/x")).resolves.toBeUndefined();
    respond = () => new Response("", { status: 200 });
    await expect(api("GET", "/v1/x")).resolves.toBeUndefined();
  });

  test("a problem document becomes an ApiError carrying it", async () => {
    respond = () => json(403, problem);
    const error = await api("GET", "/v1/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem).toEqual(problem);
    expect((error as ApiError).code).toBe("forbidden");
    expect(isCode(error, "not_found", "forbidden")).toBe(true);
    expect(isUnreachable(error)).toBe(false);
  });

  test("a network failure is status 0, unreachable", async () => {
    respond = () => Promise.reject(new TypeError("Failed to fetch"));
    const error = await api("GET", "/v1/x").catch((e: unknown) => e);
    expect(isUnreachable(error)).toBe(true);
    expect((error as ApiError).problem.status).toBe(0);
  });

  test("an HTML answer (a proxy, the SPA fallback) keeps its status and says nothing invented", async () => {
    respond = () => new Response("<!doctype html><p>Bad gateway</p>", { status: 502 });
    const error = (await api("GET", "/v1/x").catch((e: unknown) => e)) as ApiError;
    expect(error.problem.status).toBe(502);
    expect(error.problem.code).toBe("internal_error");
    expect(error.problem.title).toBe("Something went wrong");
  });

  test("an HTML 200 is a failure too, not a parse error", async () => {
    respond = () => new Response("<!doctype html>", { status: 200 });
    await expect(api("GET", "/v1/x")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("problemFrom", () => {
  test("keeps field errors and the revision conflict's current copy", () => {
    const p = problemFrom(409, {
      ...problem,
      status: 409,
      code: "revision_conflict",
      errors: [{ path: "name", code: "too_long", message: "Shorter, please." }, { path: 3 }],
      current: { rev: 4, doc: { a: 1 } },
    });
    expect(p.errors).toEqual([{ path: "name", code: "too_long", message: "Shorter, please." }]);
    expect(p.current).toEqual({ rev: 4, doc: { a: 1 } });
  });

  test("keeps the text params a refusal names and drops the rest", () => {
    const p = problemFrom(422, {
      ...problem,
      code: "deal_stage_requirements",
      params: { missing: "value, expected_close", stage: "Proposal", count: 2 },
    });
    expect(p.params).toEqual({ missing: "value, expected_close", stage: "Proposal" });
    expect(problemFrom(422, problem).params).toBeUndefined();
  });

  test("the HTTP status wins over the body's", () => {
    expect(problemFrom(404, { ...problem, status: 200 }).status).toBe(404);
  });

  test.each([
    [401, "unauthenticated"],
    [403, "forbidden"],
    [404, "not_found"],
    [500, "internal_error"],
    [418, "internal_error"],
  ])("a bare %i means %s", (status, code) => {
    expect(problemFrom(status, "not a problem").code).toBe(code);
  });

  test("Arabic text from the api is passed through as written", () => {
    const p = problemFrom(403, { ...problem, title: "دورك لا يسمح بذلك", fix: "اطلب الإذن من المسؤول." });
    expect(p.title).toBe("دورك لا يسمح بذلك");
    expect(p.fix).toBe("اطلب الإذن من المسؤول.");
  });
});

describe("helpers", () => {
  test("fieldErrors keeps the first message per path", () => {
    const error = new ApiError(
      problemFrom(400, {
        ...problem,
        code: "validation_failed",
        errors: [
          { path: "email", code: "a", message: "First" },
          { path: "email", code: "b", message: "Second" },
          { path: "name", code: "c", message: "Name" },
        ],
      }),
    );
    expect(fieldErrors(error)).toEqual({ email: "First", name: "Name" });
    expect(fieldErrors(new Error("x"))).toEqual({});
  });

  test("csrfHeaders follows the remembered token", () => {
    expect(csrfHeaders()).toEqual({});
    setCsrfToken("tok");
    expect(csrfHeaders()).toEqual({ "x-csrf-token": "tok" });
  });
});

describe("apiPath", () => {
  test("encodes every interpolated value as one path segment", () => {
    expect(apiPath`/v1/admin/users/${"usr_1"}/suspend`).toBe("/v1/admin/users/usr_1/suspend");
    // A value can never add a segment, a query or a fragment to the path it is put in.
    expect(apiPath`/v1/admin/users/${"../admins"}`).toBe("/v1/admin/users/..%2Fadmins");
    expect(apiPath`/v1/admin/plans/${"a?b#c"}/draft`).toBe("/v1/admin/plans/a%3Fb%23c/draft");
    expect(apiPath`/v1/admin/subscriptions/${"sub 1"}/${"cancel"}`).toBe("/v1/admin/subscriptions/sub%201/cancel");
  });

  test("leaves the literal parts alone, and encodes Arabic and numbers", () => {
    expect(apiPath`/v1/admin/plans/${"خطة"}`).toBe(`/v1/admin/plans/${encodeURIComponent("خطة")}`);
    expect(apiPath`/v1/x/${42}`).toBe("/v1/x/42");
    expect(apiPath`/v1/admin/admins`).toBe("/v1/admin/admins");
  });
});
