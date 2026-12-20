import { countMetric } from "@wakeel/telemetry";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

/**
 * Where browsers report Content-Security-Policy violations on the Studio and the Back Office
 * (security audit F-04). The policy starts as Report-Only: these reports say what an enforced
 * policy would have blocked, so it can be tightened or switched on with evidence.
 *
 * Unauthenticated (browsers send no credentials with a report) and same-origin through the Studio's
 * proxy. A report is untrusted input: it is parsed, cut down to the directive and the origin and path
 * of what was blocked (never a query string, which can carry tokens), logged at warn and counted.
 * Answers 204 whatever it receives, so it tells a caller nothing.
 */

const MAX_BODY_BYTES = 16 * 1024;
const PER_ADDRESS_PER_MINUTE = 30;

/** The legacy `report-uri` shape (application/csp-report). */
const LegacyReport = z.object({
  "csp-report": z.object({
    "document-uri": z.string().max(2048).optional(),
    "effective-directive": z.string().max(100).optional(),
    "violated-directive": z.string().max(500).optional(),
    "blocked-uri": z.string().max(2048).optional(),
    disposition: z.string().max(20).optional(),
  }),
});

/** The Reporting API shape (application/reports+json): an array of reports. */
const ReportingApiReports = z
  .array(
    z.object({
      type: z.string().max(50),
      body: z
        .object({
          documentURL: z.string().max(2048).optional(),
          effectiveDirective: z.string().max(100).optional(),
          blockedURL: z.string().max(2048).optional(),
          disposition: z.string().max(20).optional(),
        })
        .optional(),
    }),
  )
  .max(20);

export interface CspViolation {
  directive: string;
  /** `inline`, `eval`, `data`, `blob`, or the blocked URL's origin and path. */
  blocked: string;
  /** The path of the page it happened on. */
  page: string;
  disposition: "report" | "enforce";
}

const DIRECTIVE = /^[a-z-]{1,40}$/;

/** Only the origin and path of a URL; the keywords browsers send stay as they are. */
export function redactUrl(raw: string | undefined): string {
  if (raw === undefined || raw === "") return "none";
  if (/^(inline|eval|wasm-eval|trusted-types-policy|trusted-types-sink|self)$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === "data:" || url.protocol === "blob:") return url.protocol.slice(0, -1);
    return `${url.origin}${url.pathname}`.slice(0, 300);
  } catch {
    return "unparsed";
  }
}

function pathOf(raw: string | undefined): string {
  if (raw === undefined) return "none";
  try {
    return new URL(raw).pathname.slice(0, 200);
  } catch {
    return "unparsed";
  }
}

const directiveOf = (raw: string | undefined) => {
  const first = (raw ?? "").trim().split(/\s+/)[0] ?? "";
  return DIRECTIVE.test(first) ? first : "unknown";
};

/** Turns either report shape into violations; anything else is no violations. */
export function readCspReports(body: unknown): CspViolation[] {
  const legacy = LegacyReport.safeParse(body);
  if (legacy.success) {
    const r = legacy.data["csp-report"];
    return [
      {
        directive: directiveOf(r["effective-directive"] ?? r["violated-directive"]),
        blocked: redactUrl(r["blocked-uri"]),
        page: pathOf(r["document-uri"]),
        disposition: r.disposition === "enforce" ? "enforce" : "report",
      },
    ];
  }
  const modern = ReportingApiReports.safeParse(body);
  if (!modern.success) return [];
  return modern.data.flatMap((r) =>
    r.type === "csp-violation" && r.body !== undefined
      ? [
          {
            directive: directiveOf(r.body.effectiveDirective),
            blocked: redactUrl(r.body.blockedURL),
            page: pathOf(r.body.documentURL),
            disposition: r.body.disposition === "enforce" ? ("enforce" as const) : ("report" as const),
          },
        ]
      : [],
  );
}

export interface CspReportDeps {
  now: () => Date;
}

/** POST /v1/csp-reports. */
export async function cspReportRoutes(app: FastifyInstance, deps: CspReportDeps): Promise<void> {
  // Scoped to this plugin: no other route accepts these content types.
  app.addContentTypeParser(
    ["application/csp-report", "application/reports+json"],
    { parseAs: "string", bodyLimit: MAX_BODY_BYTES },
    (_request, body, done) => {
      try {
        done(null, JSON.parse(body as string));
      } catch {
        done(null, undefined);
      }
    },
  );

  const seen = new Map<string, { windowStart: number; count: number }>();
  const allowed = (request: FastifyRequest) => {
    const t = deps.now().getTime();
    const entry = seen.get(request.ip);
    if (entry === undefined || t - entry.windowStart >= 60_000) {
      if (seen.size > 10_000) seen.clear();
      seen.set(request.ip, { windowStart: t, count: 1 });
      return true;
    }
    entry.count++;
    return entry.count <= PER_ADDRESS_PER_MINUTE;
  };

  app.post("/v1/csp-reports", { bodyLimit: MAX_BODY_BYTES }, async (request, reply) => {
    if (allowed(request)) {
      for (const violation of readCspReports(request.body)) {
        countMetric("wakeel_csp_violations_total", { mode: violation.disposition });
        request.log.warn(violation, "content security policy violation");
      }
    }
    return reply.code(204).send();
  });
}
