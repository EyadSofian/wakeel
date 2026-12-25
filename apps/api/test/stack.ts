import { randomBytes } from "node:crypto";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import {
  createAuthService,
  type EmailMessage,
  type EmailService,
  memoryEmail,
  type SocialProviderConfig,
} from "@wakeel/auth";
import type { SendResult, WebhookRequest } from "@wakeel/bridge";
import { API_LIMITS } from "@wakeel/config";
import type { ModelProvider } from "@wakeel/contracts";
import { createDatabase, type Database, type Keyring, memoryObjectStore } from "@wakeel/db";
import { databaseNow, type StartedTestDatabase, startTestDatabase } from "@wakeel/db/testing";
import { createLogger } from "@wakeel/telemetry";
import { Redis } from "ioredis";
import { expect } from "vitest";
import { type App, buildApp } from "../src/app";
import type { AgentRoutesDeps } from "../src/routes/agents";
import type { BillingDeps } from "../src/routes/billing";
import { Signals } from "../src/routes/bridge/signals";
import type { IntegrationRoutesDeps } from "../src/routes/integrations";
import type { KnowledgeDeps } from "../src/routes/knowledge";
import type { StudioDeps } from "../src/studio";
import { standInWorker } from "./stand-in-worker";

const noMail: IntegrationRoutesDeps["mail"] = () => async () => {
  throw new Error("This test sends no mail.");
};

const noDatabase: IntegrationRoutesDeps["database"] = () => async () => {
  throw new Error("This test reads no customer database.");
};

/** The api on real Postgres (app_rw) and Redis, as main.ts wires it, for Studio API tests. */
export const REDIS_IMAGE =
  "redis:7.2.17-alpine@sha256:2f66de68111e64c3927859f158f8e666066dae2b97d9f82770a6f37a5aa1c335";
export const STUDIO = "https://studio.wakeel.test";
export const PASSWORD = "correct horse battery";

/** Later than any account these tests create, so the gate never fires by accident. */
const FAR_FUTURE = new Date("2999-01-01T00:00:00.000Z");

export interface Stack {
  app: App;
  db: Database;
  pg: StartedTestDatabase;
  /** With `bridge: true`: conversations enqueued for a turn, in order. */
  jobs: string[];
  /** With `bridge: true`: run the stand-in worker for each enqueued conversation at once. */
  autoWork: { on: boolean };
  /** With `bridge: true`: what the webhook sender was asked to send, and what it answers. */
  webhook: { sent: WebhookRequest[]; answer: SendResult; jobs: string[] };
  /** With `inbox: true`: what the inbox routes enqueued or published, in order. */
  inbox: { outbound: string[]; turns: string[]; events: unknown[] };
  /** With `bridge: true`: Redis PUBLISH, as the worker does. */
  publish(channel: string, message: string): Promise<void>;
  /** The keyring the API seals signing secrets with. */
  keyring: Keyring;
  /** The in-memory object store uploads are presigned against. */
  objectStore: ReturnType<typeof memoryObjectStore>;
  /** The key admin audit address hashes are made with (ADR-103). */
  auditIpKey: Uint8Array;
  /** Every message the account lifecycle tried to send. Nothing leaves the process. */
  email: EmailService & { readonly sent?: readonly EmailMessage[] };
  /** Mail the api could not hand to the transport. A reset still answers 202, so this is the only sign. */
  emailFailures: { flow: string; code: string; transport: string }[];
  /**
   * Creates a password account regardless of this stack's registration mode.
   *
   * Stands for an account that existed before registration closed. Returns its user id.
   */
  seedPasswordUser(email: string, password: string): Promise<string>;
  stop(): Promise<void>;
}

export async function startStack(
  options: {
    now?: () => Date;
    extraRoutes?: (app: App, deps: StudioDeps) => void;
    bridge?: boolean;
    knowledge?: KnowledgeDeps;
    /** Studio v2 agents: the model layer the Architect drafts with (a fake in tests). */
    agents?: { llm: AgentRoutesDeps["llm"]; mcpEgress?: AgentRoutesDeps["mcpEgress"] };
    /** Overrides the in-process transport. Only the sandbox end-to-end suite passes one. */
    email?: EmailService;
    /**
     * OAuth credentials, so a suite can start a real provider sign-in. Nothing is sent to the
     * provider: only the authorization URL and the cookies that go with it are built.
     */
    social?: SocialProviderConfig;
    /** Holds every account this stack creates to the verification rule. */
    enforceEmailVerification?: boolean;
    /**
     * Whether the public password sign-up works.
     *
     * Defaults to "open", because most suites sign up only to get a session and the product
     * rule they are testing is not registration. The suite that is about the rule asks for
     * "google-only" and gets the refusal.
     */
    publicRegistration?: "open" | "google-only";
    /** Providers the platform has keys for (ADR-088). None by default. */
    platformProviders?: ModelProvider[];
    /** Payments through a fake Polar (ADR-106). Off by default, as in a deployment without the secrets. */
    billing?: BillingDeps;
    /** Mounts the native inbox routes (ADR-114) with recording stand-ins for the queue and realtime. */
    inbox?: boolean;
    /** Mounts the integration routes (ADR-120) with this network in place of egress. */
    integrationsHttp?: IntegrationRoutesDeps["http"];
    integrationsMail?: IntegrationRoutesDeps["mail"];
    integrationsDatabase?: IntegrationRoutesDeps["database"];
  } = {},
): Promise<Stack> {
  const [pg, redisContainer]: [StartedTestDatabase, StartedRedisContainer] = await Promise.all([
    startTestDatabase(),
    new RedisContainer(REDIS_IMAGE).start(),
  ]);
  const db = createDatabase({ url: pg.urls.rw });
  // Rows stamp the database's clock (a grant's `granted_at`), and the API asks "is it live yet?" with
  // its own. So the API's clock is the database's, read once at start and then advanced by the
  // monotonic clock: a host wall clock that has drifted from the VM's cannot move it. The monotonic
  // reading is taken before the query, so the clock errs forward by at most the round trip, which is
  // the safe side for "granted at or before now".
  const monotonicAtStart = performance.now();
  const databaseAtStart = (await databaseNow(pg.urls)).getTime();
  const stackNow = () => new Date(databaseAtStart + (performance.now() - monotonicAtStart));
  const redis = new Redis(redisContainer.getConnectionUrl(), { maxRetriesPerRequest: 1 });
  const email = options.email ?? memoryEmail();
  const emailFailures: Stack["emailFailures"] = [];
  const auth = createAuthService({
    email,
    onEmailFailure: (event) => emailFailures.push(event),
    db,
    redis,
    secret: "test-only-auth-secret-0123456789abcdef",
    baseUrl: "https://api.wakeel.test",
    studioOrigin: STUDIO,
    signInFailuresPerMinute: API_LIMITS.signInFailuresPerMinute,
    publicRegistration: options.publicRegistration ?? "open",
    ...(options.social ? { social: options.social } : {}),
  });

  /*
   * A second service on the same database, with registration open.
   *
   * Used only by `seedPasswordUser`, to create an account the way one was created before
   * registration closed. That is the position every current customer is in, and it is the only
   * honest way to test that closing the door did not lock them out: hand-writing a password
   * hash would test our idea of better-auth's format rather than better-auth.
   */
  const legacyAuth = createAuthService({
    email,
    db,
    redis,
    secret: "test-only-auth-secret-0123456789abcdef",
    baseUrl: "https://api.wakeel.test",
    studioOrigin: STUDIO,
    signInFailuresPerMinute: API_LIMITS.signInFailuresPerMinute,
    publicRegistration: "open",
  });
  const keyring: Keyring = { current: { version: 1, key: new Uint8Array(randomBytes(32)) } };
  const objectStore = memoryObjectStore();
  const auditIpKey = new Uint8Array(randomBytes(32));
  const deps: StudioDeps = {
    /*
     * The verification gate is off unless a suite asks for it.
     *
     * Most suites are about something else and sign up only to get a session; making every one of
     * them redeem a link would be noise in a hundred tests to exercise one rule. The suite that is
     * about the rule passes `enforceEmailVerification` and gets it from the epoch.
     */
    emailVerificationEnforcedFrom: options.enforceEmailVerification ? new Date(0) : FAR_FUTURE,
    auth,
    apiPublicUrl: "https://api.wakeel.test",
    studioOrigin: STUDIO,
    db,
    now: options.now ?? stackNow,
    keyring,
    objectStore,
    auditIpKey,
  };
  const jobs: string[] = [];
  const autoWork = { on: false };
  const webhook: Stack["webhook"] = { sent: [], answer: { kind: "response", status: 200 }, jobs: [] };
  // The Bridge deps, for routes that run the inbound path (the Studio emulator, ADR-025).
  const publisher = options.bridge ? new Redis(redisContainer.getConnectionUrl()) : undefined;
  const subscriber = options.bridge ? new Redis(redisContainer.getConnectionUrl()) : undefined;
  const work = publisher ? standInWorker(db, publisher) : undefined;
  const inbox: Stack["inbox"] = { outbound: [], turns: [], events: [] };
  const app = buildApp({
    role: "all",
    ...(options.inbox
      ? {
          inbox: {
            db,
            keyring,
            objectStore,
            publicBase: "https://api.wakeel.test",
            enqueueOutbound: async (_workspaceId: string, outboundId: string) => void inbox.outbound.push(outboundId),
            enqueueTurn: async (conversationId: string) => void inbox.turns.push(conversationId),
            publish: async (_workspaceId: string, event: unknown) => void inbox.events.push(event),
            subscribe: async () => async () => undefined,
            http: () => async () => ({ status: 200, headers: {}, text: JSON.stringify({ name: "Page" }) }),
          },
        }
      : {}),
    logger: createLogger({ service: "api", level: (process.env["TEST_LOG"] as "error" | undefined) ?? "silent" }),
    studio: deps,
    ...(options.knowledge ? { knowledge: options.knowledge } : {}),
    ...(options.agents ? { agents: options.agents } : {}),
    models: { offeredProviders: () => options.platformProviders ?? [] },
    ...(options.billing ? { billing: options.billing } : {}),
    ...(options.integrationsHttp
      ? {
          integrations: {
            outboundAddress: "203.0.113.10",
            http: options.integrationsHttp,
            mail: options.integrationsMail ?? noMail,
            database: options.integrationsDatabase ?? noDatabase,
          },
        }
      : {}),
    ...(subscriber && work
      ? {
          bridge: {
            db,
            signals: new Signals(subscriber),
            enqueueTurn: async (conversationId: string) => {
              jobs.push(conversationId);
              if (autoWork.on) setImmediate(() => void work(conversationId));
            },
            // A wait ends only by the turn-done signal while the stand-in runs; at once otherwise.
            sleep: () => (autoWork.on ? new Promise<void>(() => {}) : Promise.resolve()),
            enqueueWebhook: async (conversationId: string) => {
              webhook.jobs.push(conversationId);
            },
            sender: {
              send: async (request: WebhookRequest) => {
                webhook.sent.push(request);
                return webhook.answer;
              },
            },
            keyring,
          },
        }
      : {}),
  });
  options.extraRoutes?.(app, deps);
  await app.ready();
  return {
    app,
    db,
    pg,
    jobs,
    autoWork,
    webhook,
    inbox,
    keyring,
    objectStore,
    auditIpKey,
    email,
    emailFailures,
    async seedPasswordUser(email, password) {
      const { value } = await legacyAuth.signUp(
        { name: "Legacy Account", email, password },
        { headers: new Headers({ origin: STUDIO }), ip: "127.0.0.1" },
      );
      return value.user.id;
    },
    publish: async (channel, message) => {
      await publisher?.publish(channel, message);
    },
    async stop() {
      await app.close();
      await Promise.allSettled([db.close(), redis.quit(), publisher?.quit(), subscriber?.quit()]);
      await Promise.allSettled([pg.stop(), redisContainer.stop()]);
    },
  };
}

let counter = 0;
export const uniqueEmail = () => `user${Date.now()}${counter++}@example.test`;

type InjectResponse = Awaited<ReturnType<App["inject"]>>;

/** A signed-up user and what a browser would send back: the cookie and the CSRF token. */
export interface Browser {
  userId: string;
  email: string;
  cookie: string;
  csrf: string;
  get(url: string): Promise<InjectResponse>;
  send(
    method: "POST" | "PATCH" | "PUT" | "DELETE",
    url: string,
    body?: unknown,
    headers?: Record<string, string>,
  ): Promise<InjectResponse>;
}

export const cookieHeader = (raw: unknown) =>
  (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []).map((c: string) => c.split(";")[0]).join("; ");

export async function signUp(app: App, email = uniqueEmail(), name = "عضو Test"): Promise<Browser> {
  const res = await app.inject({
    method: "POST",
    url: "/v1/auth/sign-up",
    headers: { origin: STUDIO },
    payload: { name, email, password: PASSWORD },
  });
  expect(res.statusCode, res.body).toBe(201);
  return asBrowser(app, {
    userId: res.json().user.id,
    email,
    cookie: cookieHeader(res.headers["set-cookie"]),
    csrf: res.json().csrfToken as string,
  });
}

/** A browser for a session the suite already holds, such as one rotated by two-factor enrolment. */
export function asBrowser(app: App, who: Pick<Browser, "userId" | "email" | "cookie" | "csrf">): Browser {
  const { cookie, csrf } = who;
  return {
    ...who,
    get: (url) => app.inject({ method: "GET", url, headers: { cookie } }),
    send: (method, url, body, headers = {}) =>
      app.inject({
        method,
        url,
        headers: { cookie, origin: STUDIO, "x-csrf-token": csrf, ...headers },
        ...(body === undefined ? {} : { payload: body as object }),
      }),
  };
}
