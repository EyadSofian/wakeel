import Fastify from "fastify";
import { describe, expect, test } from "vitest";
import { cspReportRoutes, readCspReports, redactUrl } from "../src/routes/csp-reports";

/** Security audit F-04: the CSP report endpoint keeps what helps and drops what could leak. */

describe("readCspReports", () => {
  test("reads the legacy report-uri shape", () => {
    expect(
      readCspReports({
        "csp-report": {
          "document-uri": "https://wakeelk.org/w/ws_1/b/bot_1?token=secret",
          "violated-directive": "script-src-elem",
          "effective-directive": "script-src-elem",
          "blocked-uri": "https://evil.test/x.js?session=abc",
          disposition: "report",
        },
      }),
    ).toEqual([
      {
        directive: "script-src-elem",
        blocked: "https://evil.test/x.js",
        page: "/w/ws_1/b/bot_1",
        disposition: "report",
      },
    ]);
  });

  test("reads the Reporting API shape and skips other report types", () => {
    expect(
      readCspReports([
        {
          type: "csp-violation",
          body: {
            documentURL: "https://wakeelk.org/admin/",
            effectiveDirective: "connect-src",
            blockedURL: "https://files.wakeelk.org/bucket/key?X-Amz-Signature=s",
            disposition: "enforce",
          },
        },
        { type: "deprecation", body: {} },
      ]),
    ).toEqual([
      {
        directive: "connect-src",
        blocked: "https://files.wakeelk.org/bucket/key",
        page: "/admin/",
        disposition: "enforce",
      },
    ]);
  });

  test.each([
    ["inline", "inline"],
    ["eval", "eval"],
    ["data:image/png;base64,AAAA", "data"],
    ["blob:https://wakeelk.org/1234", "blob"],
    ["not a url", "unparsed"],
    [undefined, "none"],
  ])("blocked %s is kept as %s", (raw, kept) => {
    expect(redactUrl(raw)).toBe(kept);
  });

  test("a directive that is not a directive is not logged as one", () => {
    const [v] = readCspReports({ "csp-report": { "violated-directive": "<script>alert(1)</script>" } });
    expect(v?.directive).toBe("unknown");
  });

  test("anything else is no violations", () => {
    expect(readCspReports({ hello: "world" })).toEqual([]);
    expect(readCspReports("text")).toEqual([]);
  });
});

describe("POST /v1/csp-reports", () => {
  const build = () => {
    const logged: unknown[] = [];
    const app = Fastify({
      loggerInstance: {
        level: "info",
        info: () => {},
        error: () => {},
        debug: () => {},
        fatal: () => {},
        trace: () => {},
        warn: (obj: unknown) => logged.push(obj),
        silent: () => {},
        child() {
          return this;
        },
      } as never,
    });
    void app.register(cspReportRoutes, { now: () => new Date("2026-12-20T12:00:00Z") });
    return { app, logged };
  };
  const report = JSON.stringify({
    "csp-report": { "effective-directive": "img-src", "blocked-uri": "https://x.test/a" },
  });

  test("answers 204 and logs the cut-down violation", async () => {
    const { app, logged } = build();
    const res = await app.inject({
      method: "POST",
      url: "/v1/csp-reports",
      headers: { "content-type": "application/csp-report" },
      payload: report,
    });
    expect(res.statusCode).toBe(204);
    expect(logged).toContainEqual({
      directive: "img-src",
      blocked: "https://x.test/a",
      page: "none",
      disposition: "report",
    });
  });

  test("a body that is not JSON is still 204 and logs nothing", async () => {
    const { app, logged } = build();
    const res = await app.inject({
      method: "POST",
      url: "/v1/csp-reports",
      headers: { "content-type": "application/reports+json" },
      payload: "{nope",
    });
    expect(res.statusCode).toBe(204);
    expect(logged).toEqual([]);
  });

  test("a body over 16 KB is refused", async () => {
    const { app } = build();
    const res = await app.inject({
      method: "POST",
      url: "/v1/csp-reports",
      headers: { "content-type": "application/csp-report" },
      payload: JSON.stringify({ "csp-report": { "blocked-uri": "x".repeat(20_000) } }),
    });
    expect(res.statusCode).toBe(413);
  });

  test("one address is logged at most 30 times a minute", async () => {
    const { app, logged } = build();
    for (let i = 0; i < 40; i++) {
      await app.inject({
        method: "POST",
        url: "/v1/csp-reports",
        headers: { "content-type": "application/csp-report" },
        payload: report,
      });
    }
    expect(logged).toHaveLength(30);
  });
});
