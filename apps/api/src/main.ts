/** api service entry: load config, check dependencies, listen, shut down cleanly. */
import { createAuthService, createEmailService } from "@wakeel/auth";
import { egressSender } from "@wakeel/bridge";
import { egressHttp } from "@wakeel/channels";
import {
  API_LIMITS,
  apiEnv,
  authEnv,
  billingEnv,
  commonEnv,
  databaseEnv,
  egressClientEnv,
  emailEnv,
  loadConfigOrExit,
  masterKeyEnv,
  oauthEnv,
  objectStoreEnv,
  platformModelEnv,
  redisEnv,
} from "@wakeel/config";
import { egressHttpPort, egressMailPort } from "@wakeel/connectors";
import { createDatabase, effectiveModelTier, s3ObjectStore } from "@wakeel/db";
import { createLlm, planModels, platformCredentials, platformKeysFrom, registry } from "@wakeel/llm";
import { recordUsage, rerankThroughEgress, workspaceCredentials } from "@wakeel/retrieval/service";
import { countMetric, createLogger } from "@wakeel/telemetry";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { auditIpKey } from "./admin";
import { buildApp } from "./app";
import { polarHttpClient } from "./billing/polar";
import { startBillingReconciler } from "./billing/reconciler";
import { mcpThroughEgress } from "./mcp-egress";
import { Signals } from "./routes/bridge/signals";

const config = loadConfigOrExit({
  ...commonEnv,
  ...databaseEnv,
  ...redisEnv,
  ...apiEnv,
  ...authEnv,
  ...emailEnv,
  ...oauthEnv,
  // testWebhook signs and sends through egress (ADR-029 §4).
  ...egressClientEnv,
  ...masterKeyEnv,
  // ADR-088: Wakeelk's own provider keys; customers never enter one.
  ...platformModelEnv,
  // Uploads are presigned against the object store (ADR-039).
  ...objectStoreEnv,
  // ADR-106: payments through Polar; optional, off until both secrets are set.
  ...billingEnv,
});
if (config) {
  const logger = createLogger({ service: "api", level: config.logLevel });
  const db = createDatabase({
    url: config.databaseUrl,
    applicationName: "wakeel-api",
    onRlsDenied: () => countMetric("wakeel_rls_denied_total"),
  });
  const redis = new Redis(config.redisUrl.reveal(), { lazyConnect: true, maxRetriesPerRequest: 1 });

  try {
    // Refuse to start as a role that bypasses row-level security (ADR-004).
    const { role } = await db.verify();
    await redis.connect();
    logger.info({ dbRole: role, apiRole: config.role }, "dependencies ready");
  } catch (err) {
    logger.fatal({ err }, "cannot start");
    process.exit(1);
  }

  // Verification and password reset need a provider. Without one the service reports itself not
  // ready and those two flows fail with email_not_configured; the api still starts.
  const email = createEmailService({
    resendApiKey: config.resendApiKey?.reveal(),
    from: config.emailFrom,
    replyTo: config.emailReplyTo,
  });
  const emailReadiness = email.readiness();
  logger.info(
    { transport: emailReadiness.transport, ready: emailReadiness.ready },
    emailReadiness.ready ? "transactional email ready" : "transactional email not configured",
  );

  // A provider needs both halves of its credentials; one without the other is not registered,
  // so a half-finished setup offers nothing rather than a button that fails at the provider.
  const pair = (id: string | undefined, secret: string | undefined) =>
    id !== undefined && id !== "" && secret !== undefined && secret !== ""
      ? { clientId: id, clientSecret: secret }
      : undefined;
  const google = pair(config.googleClientId, config.googleClientSecret?.reveal());
  // Google only (ADR-078 §9). GitHub was removed on 2026-12-10; accounts rows for it are kept.
  const social = { ...(google ? { google } : {}) };
  logger.info(
    { providers: Object.keys(social), publicRegistration: config.publicRegistration },
    "oauth providers configured",
  );

  const auth = createAuthService({
    db,
    redis,
    email,
    social,
    secret: config.authSecret.reveal(),
    baseUrl: config.apiPublicUrl,
    studioOrigin: config.studioOrigin,
    signInFailuresPerMinute: API_LIMITS.signInFailuresPerMinute,
    publicRegistration: config.publicRegistration,
    // A reset answers 202 whether or not the address exists, so a transport that is unconfigured
    // or failing looks exactly like a delivered message from outside. This is the only place it
    // is visible, so it is logged at error: someone is waiting for mail that is not coming.
    onEmailFailure: (event) => logger.error(event, "auth email could not be sent"),
  });

  // ADR-103: which key the audit trail's address hashes use. The source is logged, never the key.
  logger.info(
    { source: config.adminAuditIpKey === undefined ? "derived from AUTH_SECRET" : "ADMIN_AUDIT_IP_KEY" },
    "admin audit address key",
  );

  // The Bridge API enqueues turns and waits on their signals (§4.2, §9.3).
  const redisUrl = config.redisUrl.reveal();
  const subscriber = new Redis(redisUrl);
  const turnQueue = new Queue("turn", { connection: { url: redisUrl, maxRetriesPerRequest: null } });
  const webhookQueue = new Queue("webhook", { connection: { url: redisUrl, maxRetriesPerRequest: null } });
  const evalQueue = new Queue("eval", { connection: { url: redisUrl, maxRetriesPerRequest: null } });
  const keyring = {
    current: { version: config.masterKeyVersion, key: config.masterKey.reveal() },
    previous: config.previousMasterKeys.reveal(),
  };
  const objectStore = s3ObjectStore({
    endpoint: config.s3Endpoint,
    ...(config.s3PublicEndpoint ? { publicEndpoint: config.s3PublicEndpoint } : {}),
    region: config.s3Region,
    bucket: config.s3Bucket,
    accessKeyId: config.s3AccessKeyId,
    secretAccessKey: config.s3SecretAccessKey.reveal(),
  });
  const syncQueue = new Queue("kb-sync", { connection: { url: redisUrl, maxRetriesPerRequest: null } });
  // The native inbox (ADR-114): sends and realtime. Events are ids only; the page refetches.
  const inboxQueue = new Queue("inbox", { connection: { url: redisUrl, maxRetriesPerRequest: null } });
  const inboxPublisher = new Redis(redisUrl);
  const inboxSignals = new Signals(subscriber);
  // ADR-088: platform keys first; a workspace's own key only for a provider the platform does not offer.
  const credentials = platformCredentials(
    platformKeysFrom({
      anthropic: config.platformAnthropicApiKey.reveal(),
      openai: config.platformOpenaiApiKey.reveal(),
      google: config.platformGoogleApiKey.reveal(),
      cohere: config.platformCohereApiKey.reveal(),
      teiBaseUrl: config.platformTeiBaseUrl,
      teiApiKey: config.platformTeiApiKey.reveal(),
    }),
    workspaceCredentials(db, keyring),
  );
  const plan = planModels({
    registry,
    planTier: (workspaceId) => db.withWorkspace(workspaceId, (tx) => effectiveModelTier(tx, new Date())),
  });
  const llm = createLlm({
    onError: (provider) => countMetric("wakeel_llm_errors_total", { provider }),
    credentials,
    plan,
    onUsage: recordUsage(db),
    rerankFetch: rerankThroughEgress({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
  });
  /*
   * The revision this image was built from. WAKEEL_REVISION is set by the release script just
   * before the upload; RAILWAY_GIT_COMMIT_SHA is what Railway sets when it builds from GitHub
   * itself. Reporting whichever is present makes a source-drifted deployment visible from outside
   * instead of having to be inferred from which routes answer.
   */
  const fromGit = process.env["RAILWAY_GIT_COMMIT_SHA"];
  const fromUpload = process.env["WAKEEL_REVISION"];
  // Railway's own value wins: it describes the build that actually happened, while WAKEEL_REVISION
  // is a variable that outlives the deploy that set it.
  const revision = fromGit ?? fromUpload;
  const revisionSource = fromGit === undefined || fromGit === "" ? "upload" : "git";

  /*
   * ADR-106: payments need both Polar secrets. One without the other is a half-finished setup that
   * could take a payment it would never record, so it counts as neither. Which is set is logged,
   * never the values.
   */
  const polarToken = config.polarAccessToken?.reveal();
  const polarWebhookSecret = config.polarWebhookSecret?.reveal();
  const billing =
    polarToken !== undefined && polarWebhookSecret !== undefined
      ? {
          polar: polarHttpClient({
            accessToken: polarToken,
            environment: config.polarEnvironment,
            onFailure: (failure) => logger.error(failure, "polar call failed"),
          }),
          webhookSecret: polarWebhookSecret,
        }
      : undefined;
  logger.info(
    {
      environment: config.polarEnvironment,
      token: polarToken !== undefined,
      webhookSecret: polarWebhookSecret !== undefined,
      enabled: billing !== undefined,
    },
    billing ? "payments through polar enabled" : "payments not configured",
  );

  const app = buildApp({
    ...(revision === undefined || revision === "" ? {} : { revision, revisionSource }),
    ...(billing ? { billing } : {}),
    evals: {
      enqueue: async (input) => {
        await evalQueue.add("run", input, {
          jobId: input.runId,
          attempts: 5,
          backoff: { type: "exponential", delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: true,
        });
      },
    },
    agents: {
      llm,
      mcpEgress: mcpThroughEgress({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
    },
    models: { offeredProviders: () => credentials.offeredProviders() },
    knowledge: {
      llm,
      enqueueSync: async (job) => {
        await syncQueue.add("sync", job, {
          jobId: job.sourceId,
          attempts: 3,
          backoff: { type: "exponential", delay: 30_000 },
          removeOnComplete: true,
          removeOnFail: true,
        });
      },
    },
    // The site's contact form: our own mail service to our own inbox, five messages per address and
    // per IP in ten minutes, counted in Redis so every replica shares the allowance.
    publicContact: {
      email,
      to: process.env["CONTACT_INBOX"] ?? "contact@wakeelk.org",
      allowedOrigins: [config.studioOrigin],
      allow: async (key) => {
        const redisKey = `contact:${key}`;
        const [[, count]] = (await redis.multi().incr(redisKey).expire(redisKey, 600, "NX").exec()) as [
          [unknown, number],
          unknown,
        ];
        return count <= 5;
      },
    },
    role: config.role,
    logger,
    studio: {
      auth,
      studioOrigin: config.studioOrigin,
      apiPublicUrl: config.apiPublicUrl,
      db,
      keyring,
      objectStore,
      auditIpKey: auditIpKey(config.adminAuditIpKey?.reveal(), config.authSecret.reveal()),
    },
    integrations: {
      http: (workspaceId) =>
        egressHttpPort({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId }),
      mail: (workspaceId) =>
        egressMailPort({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId }),
    },
    inbox: {
      db,
      keyring,
      objectStore,
      publicBase: config.apiPublicUrl,
      enqueueOutbound: async (workspaceId, outboundId) => {
        await inboxQueue.add(
          "outbound",
          { kind: "outbound", workspaceId, outboundId },
          { jobId: `outbound:${outboundId}`, removeOnComplete: true, removeOnFail: 100 },
        );
      },
      enqueueTurn: async (conversationId) => {
        await turnQueue.add(
          "turn",
          { conversationId },
          { jobId: conversationId, removeOnComplete: true, removeOnFail: true },
        );
      },
      publish: async (workspaceId, event) => {
        await inboxPublisher.publish(`ws:${workspaceId}:inbox`, JSON.stringify(event));
      },
      subscribe: (workspaceId, handler) =>
        inboxSignals.listen(`ws:${workspaceId}:inbox`, (message) => {
          try {
            handler(JSON.parse(message));
          } catch {
            // A malformed event is dropped; the page refetches on the next one.
          }
        }),
      http: (workspaceId) =>
        egressHttp({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId }),
    },
    bridge: {
      db,
      signals: new Signals(subscriber),
      enqueueTurn: async (conversationId) => {
        await turnQueue.add(
          "turn",
          { conversationId },
          { jobId: conversationId, removeOnComplete: true, removeOnFail: true },
        );
      },
      enqueueWebhook: async (conversationId) => {
        await webhookQueue.add(
          "webhook",
          { conversationId },
          { jobId: conversationId, removeOnComplete: true, removeOnFail: true },
        );
      },
      sender: egressSender({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
      keyring,
    },
    readiness: {
      database: async () => void (await db.verify()),
      redis: async () => {
        if ((await redis.ping()) !== "PONG") throw new Error("unexpected PING reply");
      },
    },
  });

  // Security audit F-06: a webhook that never arrived must not leave a payment without a plan, or a
  // refund with one, unnoticed. Compared once a day while payments are on.
  const stopReconciler = billing
    ? startBillingReconciler({ db, polar: billing.polar, logger, now: () => new Date() })
    : () => {};

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    stopReconciler();
    await app.close();
    await Promise.allSettled([
      db.close(),
      redis.quit(),
      subscriber.quit(),
      turnQueue.close(),
      webhookQueue.close(),
      syncQueue.close(),
      evalQueue.close(),
      inboxQueue.close(),
      inboxPublisher.quit(),
    ]);
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));

  await app.listen({ host: config.host, port: config.port });
}
