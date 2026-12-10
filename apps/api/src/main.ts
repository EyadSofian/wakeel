/** api service entry: load config, check dependencies, listen, shut down cleanly. */
import { createAuthService, createEmailService } from "@wakeel/auth";
import { egressSender } from "@wakeel/bridge";
import {
  API_LIMITS,
  apiEnv,
  authEnv,
  commonEnv,
  databaseEnv,
  egressClientEnv,
  emailEnv,
  loadConfigOrExit,
  masterKeyEnv,
  oauthEnv,
  objectStoreEnv,
  redisEnv,
} from "@wakeel/config";
import { createDatabase, s3ObjectStore } from "@wakeel/db";
import { createLlm } from "@wakeel/llm";
import { recordUsage, rerankThroughEgress, workspaceCredentials } from "@wakeel/retrieval/service";
import { countMetric, createLogger } from "@wakeel/telemetry";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { buildApp } from "./app";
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
  // Uploads are presigned against the object store (ADR-039).
  ...objectStoreEnv,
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
  const github = pair(config.githubClientId, config.githubClientSecret?.reveal());
  const social = { ...(google ? { google } : {}), ...(github ? { github } : {}) };
  logger.info({ providers: Object.keys(social) }, "oauth providers configured");

  const auth = createAuthService({
    db,
    redis,
    email,
    social,
    secret: config.authSecret.reveal(),
    baseUrl: config.apiPublicUrl,
    studioOrigin: config.studioOrigin,
    signInFailuresPerMinute: API_LIMITS.signInFailuresPerMinute,
    // A reset answers 202 whether or not the address exists, so a transport that is unconfigured
    // or failing looks exactly like a delivered message from outside. This is the only place it
    // is visible, so it is logged at error: someone is waiting for mail that is not coming.
    onEmailFailure: (event) => logger.error(event, "auth email could not be sent"),
  });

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
  const llm = createLlm({
    onError: (provider) => countMetric("wakeel_llm_errors_total", { provider }),
    credentials: workspaceCredentials(db, keyring),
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

  const app = buildApp({
    ...(revision === undefined || revision === "" ? {} : { revision, revisionSource }),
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
    agents: { llm },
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
    studio: { auth, studioOrigin: config.studioOrigin, apiPublicUrl: config.apiPublicUrl, db, keyring, objectStore },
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

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    await app.close();
    await Promise.allSettled([
      db.close(),
      redis.quit(),
      subscriber.quit(),
      turnQueue.close(),
      webhookQueue.close(),
      syncQueue.close(),
      evalQueue.close(),
    ]);
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));

  await app.listen({ host: config.host, port: config.port });
}
