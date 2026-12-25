import { AppError, newRequestId, REQUEST_ID_PATTERN } from "@wakeel/contracts";
import { type Logger, METRICS_CONTENT_TYPE, renderMetrics } from "@wakeel/telemetry";
import Fastify from "fastify";
import { PROBLEM_CONTENT_TYPE, toAppError, toProblem } from "./problem";
import { adminRoutes } from "./routes/admin";
import { adminUserRoutes } from "./routes/admin-users";
import { agencyRoutes } from "./routes/agencies";
import { type AgentRoutesDeps, agentRoutes } from "./routes/agents";
import { apiKeyRoutes } from "./routes/api-keys";
import { auditRoutes } from "./routes/audit";
import { authRoutes } from "./routes/auth";
import { type BillingDeps, billingRoutes } from "./routes/billing";
import { botRoutes } from "./routes/bots";
import { type BridgeDeps, bridgeRoutes } from "./routes/bridge/index";
import { cardRoutes } from "./routes/cards";
import { configVarRoutes } from "./routes/config-vars";
import { connectionRoutes } from "./routes/connections";
import { conversationHistoryRoutes } from "./routes/conversation-history";
import { crmRoutes } from "./routes/crm";
import { cspReportRoutes } from "./routes/csp-reports";
import { emulatorRoutes } from "./routes/emulator";
import { type EvalRoutesDeps, evalRoutes } from "./routes/evals";
import { fileRoutes } from "./routes/files";
import { type InboxRoutesDeps, inboxRoutes } from "./routes/inbox";
import { type IntegrationRoutesDeps, integrationRoutes } from "./routes/integrations";
import { invitationRoutes } from "./routes/invitations";
import { type KnowledgeDeps, knowledgeRoutes } from "./routes/knowledge";
import { memberRoutes } from "./routes/members";
import { type ModelDeps as ModelRouteDeps, modelRoutes } from "./routes/models";
import { planRoutes } from "./routes/plans";
import { portableRoutes } from "./routes/portable";
import { type PublicContactDeps, publicContactRoutes } from "./routes/public-contact";
import { subscriptionRoutes } from "./routes/subscriptions";
import { tableRowRoutes } from "./routes/table-rows";
import { tableRoutes } from "./routes/tables";
import { traceRoutes } from "./routes/traces";
import { usageRoutes } from "./routes/usage";
import { versionRoutes } from "./routes/versions";
import { workspaceRoutes } from "./routes/workspaces";
import type { StudioDeps } from "./studio";

export type Role = "studio" | "bridge" | "all";

/** A dependency the service needs to serve traffic; resolves when healthy, throws otherwise. */
export type ReadinessCheck = () => Promise<void>;

export interface AppOptions {
  role: Role;
  logger: Logger;
  /**
   * Which build this is, reported by GET /health/version.
   *
   * Without it there is no way to tell from outside which revision is serving, and this project
   * has had a deployment silently replaced by older code more than once. A build that cannot be
   * identified cannot be verified, and "the site loads" is not the same as "the right code is on
   * it".
   */
  revision?: string;
  /**
   * Where `revision` came from: "git" when Railway built it from the repository and told us the
   * commit, "upload" when the release script recorded it before pushing a build up.
   *
   * It matters because the two can disagree. WAKEEL_REVISION is a stored variable: once set, it
   * keeps answering even if something later rebuilds this service from a different branch. Saying
   * which source answered is what stops a stale variable from vouching for code it never built.
   */
  revisionSource?: "git" | "upload";
  /** Checked by GET /health/ready, for example the database and Redis. */
  readiness?: Record<string, ReadinessCheck>;
  /** Per-check limit for /health/ready. */
  readinessTimeoutMs?: number;
  knowledge?: KnowledgeDeps;
  /** Which providers the platform has keys for (ADR-088); names only, never a key. */
  models?: ModelRouteDeps["platform"];
  /** Studio v2 agents (ADR-079): the model layer the Architect drafts with, and MCP through egress (ADR-109). */
  agents?: { llm: AgentRoutesDeps["llm"]; mcpEgress?: AgentRoutesDeps["mcpEgress"] };
  evals?: EvalRoutesDeps;
  /** The Studio API (sign-in, workspaces, members); mounted for roles studio and all. */
  studio?: Omit<StudioDeps, "now"> & { now?: () => Date };
  /** The native inbox (ADR-112 to 114); mounted with the Studio API. Absent: the inbox routes are off. */
  inbox?: Omit<InboxRoutesDeps, "studio">;
  /** Integration connections (ADR-120). Absent: the routes are off. */
  integrations?: Omit<IntegrationRoutesDeps, "studio">;
  /** Paying through Polar (ADR-106). Absent: payments are off and checkout says so. */
  billing?: BillingDeps;
  /** The Bridge API (task 4.5); mounted for roles bridge and all. */
  bridge?: Omit<BridgeDeps, "now"> & { now?: () => Date };
  /** The public site's contact form (POST /v1/public/contact); mounted for roles studio and all. */
  publicContact?: PublicContactDeps;
  /** Fastify `trustProxy`: which proxies may set X-Forwarded-For. Default: `TRUSTED_PROXIES`. */
  trustProxy?: boolean | string | string[];
}

const REQUEST_ID_HEADER = "x-request-id";

/**
 * Security finding F-02: the proxies whose X-Forwarded-For is believed. The api is only reachable
 * through our own Caddy (the edge, and for wakeelk.org/v1 the Studio's too), which sit on the private
 * container network; no api port is public. So a hop from a private or loopback address is ours, and
 * the client address is the nearest one that is not. A sender on the public internet is never
 * trusted, so it cannot choose its address with the header.
 */
export const TRUSTED_PROXIES = ["loopback", "uniquelocal"];

/**
 * The api service (architecture §1.1): one Fastify instance; `role` selects which route groups mount
 * so the Bridge API can scale apart from the Studio API. Every failure leaves as an RFC 9457 problem
 * document with a code from errors.ts (ADR-012); every request has a `req_` id in its logs and in the
 * `X-Request-Id` response header.
 */
export function buildApp(options: AppOptions) {
  const app = Fastify({
    loggerInstance: options.logger,
    // Accept the caller's request id only in our own format; otherwise mint one. An arbitrary
    // incoming value would end up in logs and problem documents.
    requestIdHeader: false,
    genReqId: (req) => {
      const incoming = req.headers[REQUEST_ID_HEADER];
      return typeof incoming === "string" && REQUEST_ID_PATTERN.test(incoming) ? incoming : newRequestId();
    },
    return503OnClosing: true,
    trustProxy: options.trustProxy ?? TRUSTED_PROXIES,
  });

  app.addHook("onRequest", async (request, reply) => {
    reply.header("X-Request-Id", request.id);
  });

  app.setNotFoundHandler(async (request, reply) => {
    const problem = toProblem(new AppError("not_found"), request.id);
    return reply.code(problem.status).type(PROBLEM_CONTENT_TYPE).send(problem);
  });

  app.setErrorHandler(async (error, request, reply) => {
    const appError = toAppError(error);
    const problem = toProblem(appError, request.id);
    if (problem.status >= 500) {
      request.log.error({ err: error, code: problem.code }, "request failed");
    } else {
      request.log.info({ code: problem.code, status: problem.status }, "request rejected");
    }
    return reply.code(problem.status).type(PROBLEM_CONTENT_TYPE).send(problem);
  });

  app.get("/health/live", async () => ({ status: "ok" }));

  /*
   * What is actually running. Unauthenticated on purpose: a release check has to work before
   * anyone signs in, and a commit hash identifies a build without revealing anything about it.
   */
  const startedAt = new Date().toISOString();
  app.get("/health/version", async () => ({
    revision: options.revision ?? "unknown",
    source: options.revisionSource ?? "unknown",
    startedAt,
  }));

  app.get("/health/ready", async (_request, reply) => {
    const checks = Object.entries(options.readiness ?? {});
    const timeoutMs = options.readinessTimeoutMs ?? 2_000;
    const results = await Promise.all(
      checks.map(async ([name, check]) => {
        try {
          await withTimeout(check(), timeoutMs);
          return [name, "ok"] as const;
        } catch (err) {
          app.log.warn({ check: name, err }, "readiness check failed");
          return [name, "failed"] as const;
        }
      }),
    );
    const ok = results.every(([, r]) => r === "ok");
    // Names and outcomes only: failure details stay in the log.
    return reply.code(ok ? 200 : 503).send({ status: ok ? "ok" : "unavailable", checks: Object.fromEntries(results) });
  });

  // Route groups mount here as phases add them: Studio API under /v1/workspaces (roles studio, all),
  // Bridge API under /v1/bridge (roles bridge, all).
  app.decorate("role", options.role);
  app.get("/metrics", (_request, reply) => reply.type(METRICS_CONTENT_TYPE).send(renderMetrics()));

  if (options.publicContact && options.role !== "bridge") {
    void app.register(publicContactRoutes, options.publicContact);
  }

  if (options.studio && options.role !== "bridge") {
    const deps: StudioDeps = { ...options.studio, now: options.studio.now ?? (() => new Date()) };
    // Security audit F-04: where the Studio's and Back Office's browsers report CSP violations.
    void app.register(cspReportRoutes, { now: deps.now });
    void app.register(authRoutes, deps);
    void app.register(adminRoutes, deps);
    void app.register(adminUserRoutes, deps);
    void app.register(planRoutes, deps);
    void app.register(subscriptionRoutes, deps);
    void app.register(billingRoutes, { studio: deps, ...(options.billing ? { billing: options.billing } : {}) });
    void app.register(workspaceRoutes, deps);
    void app.register(memberRoutes, deps);
    void app.register(agencyRoutes, deps);
    void app.register(invitationRoutes, deps);
    void app.register(apiKeyRoutes, deps);
    void app.register(auditRoutes, deps);
    void app.register(usageRoutes, deps);
    void app.register(botRoutes, deps);
    void app.register(versionRoutes, deps);
    if (options.evals) void app.register(evalRoutes, { studio: deps, queue: options.evals });
    void app.register(cardRoutes, deps);
    if (options.integrations) void app.register(integrationRoutes, { studio: deps, ...options.integrations });
    void app.register(configVarRoutes, deps);
    void app.register(fileRoutes, deps);
    void app.register(knowledgeRoutes, {
      studio: deps,
      ...(options.knowledge ? { knowledge: options.knowledge } : {}),
    });
    void app.register(portableRoutes, deps);
    void app.register(traceRoutes, deps);
    void app.register(conversationHistoryRoutes, deps);
    if (options.inbox) void app.register(inboxRoutes, { studio: deps, ...options.inbox });
    if (options.inbox) void app.register(crmRoutes, { studio: deps, db: options.inbox.db });
    void app.register(tableRoutes, deps);
    void app.register(tableRowRoutes, deps);
    void app.register(modelRoutes, {
      studio: deps,
      keyring: deps.keyring,
      ...(options.models ? { platform: options.models } : {}),
    });
  }

  // The Studio emulator runs the Bridge inbound path for the builder's session (ADR-025), and the
  // Connections screens share the Bridge's webhook tools and Test-tab path (ADR-030).
  if (options.studio && options.bridge && options.role !== "bridge") {
    void app.register(connectionRoutes, {
      studio: { ...options.studio, now: options.studio.now ?? (() => new Date()) },
      bridge: { ...options.bridge, now: options.bridge.now ?? (() => new Date()) },
    });
    if (options.agents)
      void app.register(agentRoutes, {
        studio: { ...options.studio, now: options.studio.now ?? (() => new Date()) },
        bridge: { ...options.bridge, now: options.bridge.now ?? (() => new Date()) },
        llm: options.agents.llm,
        ...(options.agents.mcpEgress ? { mcpEgress: options.agents.mcpEgress } : {}),
      });
    void app.register(emulatorRoutes, {
      studio: { ...options.studio, now: options.studio.now ?? (() => new Date()) },
      bridge: { ...options.bridge, now: options.bridge.now ?? (() => new Date()) },
    });
  }

  if (options.bridge && options.role !== "studio") {
    void app.register(bridgeRoutes, { ...options.bridge, now: options.bridge.now ?? (() => new Date()) });
  }

  return app;
}

export type App = ReturnType<typeof buildApp>;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

declare module "fastify" {
  interface FastifyInstance {
    role: Role;
  }
}
