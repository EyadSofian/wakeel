/** worker service entry: load config, consume the selected queues, shut down cleanly. */
import { hostname } from "node:os";
import {
  commonEnv,
  databaseEnv,
  egressClientEnv,
  KB_LIMITS,
  loadConfigOrExit,
  masterKeyEnv,
  objectStoreEnv,
  parserClientEnv,
  platformModelEnv,
  redisEnv,
  sandboxClientEnv,
  WORKER_LIMITS,
  workerEnv,
} from "@wakeel/config";
import { egressDatabasePort, egressMailPort } from "@wakeel/connectors";
import { AppError, mintCapabilityToken } from "@wakeel/contracts";
import {
  createDatabase,
  effectiveModelTier,
  pendingEvalRuns,
  readSecretValue,
  s3ObjectStore,
  workspaces,
} from "@wakeel/db";
import { removeUnusedFiles } from "@wakeel/inbox/pipeline";
import { createLlm, planModels, platformCredentials, platformKeysFrom, registry } from "@wakeel/llm";
import { CRAWLER_USER_AGENT, httpParser, visionOcr } from "@wakeel/retrieval";
import {
  createAutonomyRunPort,
  createCodePort,
  createExpressionPort,
  createSandboxClient,
} from "@wakeel/sandbox-client";
import { countMetric, createLogger, gaugeMetric, sampleStorageUsage, startMetricsServer } from "@wakeel/telemetry";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { STAFF_ALERT_JOB, staffAlertEnqueuer, staffAlertTask } from "./agent/alerts";
import { agentEgress } from "./agent/egress";
import { evalProcessor } from "./eval/run";
import { inboxEnqueuer, inboxEventsChannel, inboxProcessor, inboxTurnFollowUp } from "./inbox/index";
import { fileReader } from "./inbox/understand";
import {
  egressGet,
  egressRequest,
  enqueueDueSyncs,
  INGEST_SLOT_TTL_MS,
  INGEST_SLOTS,
  INGEST_WORK_SLOTS,
  ingestContextualizer,
  ingestEmbedder,
  ingestEnqueuer,
  ingestProcessor,
  mimeOf,
  redisSlotStore,
  rerankThroughEgress,
  type SharePointPort,
  syncEnqueuer,
  syncProcessor,
  turnKnowledge,
  workspaceSlots,
} from "./kb/index";
import { rollupUsage } from "./maintenance/usage-rollup";
import { purgeArchivedAgents } from "./turn/agent-purge";
import {
  aiPort,
  autonomyPort,
  maintenanceProcessor,
  modelHandoffSummary,
  recordUsage,
  type TurnDeps,
  turnEnqueuer,
  turnFollowUp,
  turnProcessor,
  workspaceCredentials,
} from "./turn/index";
import { maintainTraces } from "./turn/trace-retention";
import { egressSender, webhookEnqueuer, webhookFollowUp, webhookProcessor } from "./webhook/index";
import { startWorkers } from "./workers";

const config = loadConfigOrExit({
  ...commonEnv,
  ...redisEnv,
  ...workerEnv,
  ...databaseEnv,
  ...sandboxClientEnv,
  ...egressClientEnv,
  ...masterKeyEnv,
  // ADR-088: Wakeelk's own provider keys; customers never enter one.
  ...platformModelEnv,
  // Knowledge base ingestion (task 8.4): the object store and the parser service.
  ...objectStoreEnv,
  ...parserClientEnv,
});
if (config) {
  const logger = createLogger({ service: "worker", level: config.logLevel });
  const redisUrl = config.redisUrl.reveal();
  const db = createDatabase({
    url: config.databaseUrl,
    applicationName: "wakeel-worker",
    onRlsDenied: () => countMetric("wakeel_rls_denied_total"),
  });
  try {
    await db.verify();
  } catch (err) {
    logger.fatal({ err }, "refusing to start: the database role can bypass row-level security");
    process.exit(1);
  }

  const connection = { url: redisUrl, maxRetriesPerRequest: null };
  const turnQueue = new Queue("turn", { connection });
  const maintenanceQueue = new Queue("maintenance", { connection });
  const webhookQueue = new Queue("webhook", { connection });
  const ingestQueue = new Queue("kb-ingest", { connection });
  const syncQueue = new Queue("kb-sync", { connection });
  const evalQueue = new Queue("eval", { connection });
  const inboxQueue = new Queue("inbox", { connection });
  const enqueueIngest = ingestEnqueuer(ingestQueue);
  const enqueueSync = syncEnqueuer(syncQueue);
  const egressFor = (workspaceId: string) =>
    egressGet({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId });
  const databasesFor = (workspaceId: string) =>
    egressDatabasePort({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId });
  const mailFor = (workspaceId: string) =>
    egressMailPort({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId });
  // LangChain can send traces to LangSmith when these are set; our traces stay in our database (ADR-079).
  delete process.env["LANGSMITH_TRACING"];
  delete process.env["LANGCHAIN_TRACING_V2"];
  const realClock = {
    now: () => Date.now(),
    sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  };
  const webhooks = webhookEnqueuer(webhookQueue);
  const publisher = new Redis(redisUrl);
  const sandbox = createSandboxClient({ url: config.sandboxUrl });
  const capabilityKey = config.egressCapabilityKey.reveal();
  const keyring = {
    current: { version: config.masterKeyVersion, key: config.masterKey.reveal() },
    previous: config.previousMasterKeys.reveal(),
  };
  // ADR-087 §6: Microsoft Graph through egress; the Entra app's secret is read from the workspace's
  // sealed secrets only when a SharePoint source syncs or downloads.
  const sharepoint: SharePointPort = {
    http: (workspaceId) =>
      egressRequest({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId }),
    clientSecret: async (workspaceId, name) =>
      (await db.withWorkspace(workspaceId, (tx) => readSecretValue(tx, keyring, workspaceId, name)))?.reveal(),
  };
  // The model layer (task 6.1, ADR-088): platform keys first; a workspace's own key only for a provider the platform does not offer.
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
  // One usage event per call.
  const usage = recordUsage(db);
  const llm = createLlm({
    onError: (provider) => countMetric("wakeel_llm_errors_total", { provider }),
    credentials,
    plan,
    rerankFetch: rerankThroughEgress({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
    onUsage: (e) => usage(e).catch((err: unknown) => logger.error({ err, model: e.model }, "usage event not written")),
  });
  const runPort = createAutonomyRunPort(sandbox);
  const objectStore = s3ObjectStore({
    endpoint: config.s3Endpoint,
    ...(config.s3PublicEndpoint ? { publicEndpoint: config.s3PublicEndpoint } : {}),
    region: config.s3Region,
    bucket: config.s3Bucket,
    accessKeyId: config.s3AccessKeyId,
    secretAccessKey: config.s3SecretAccessKey.reveal(),
  });
  const parser = httpParser({
    url: config.parserUrl,
    token: config.parserToken.reveal(),
    timeoutMs: KB_LIMITS.parserTimeoutMs,
  });

  const turnDeps: TurnDeps = {
    db,
    traceStore: objectStore,
    tracePiiPatterns: config.tracePiiPatterns,
    owner: `${hostname()}:${process.pid}`,
    logger,
    enginePorts: ({ workspaceId, knowledge, tables }) => ({
      sandbox: createExpressionPort(sandbox),
      code: createCodePort(sandbox, {
        tables,
        ...(knowledge ? { kbSearch: knowledge.search.bind(knowledge) } : {}),
        // One token per exec, valid a little longer than the longest code run (ADR-023 §4).
        capabilityToken: (exec) =>
          mintCapabilityToken(capabilityKey, { ws: workspaceId, exec, exp: Math.floor(Date.now() / 1000) + 90 }),
      }),
    }),
    publish: async (channel, message) => {
      await publisher.publish(channel, message);
    },
    enqueueWebhook: webhooks.now,
    autonomy: (turn, code, knowledge, tables) =>
      autonomyPort(
        {
          db,
          llm,
          runPort,
          logger,
          publish: (channel, message) => publisher.publish(channel, message).then(() => undefined),
          ...(knowledge ? { knowledge } : {}),
          ...(tables ? { tables } : {}),
        },
        turn,
        code,
      ),
    knowledge: (turn, record) => turnKnowledge({ db, llm }, turn, record),
    // Studio v2 agents (ADR-079): the same model layer, retrieval, sandbox and egress.
    agents: {
      llm,
      knowledge: (turn) => turnKnowledge({ db, llm }, turn, () => undefined),
      code: (turn) =>
        createCodePort(sandbox, {
          capabilityToken: (exec) =>
            mintCapabilityToken(capabilityKey, { ws: turn.workspaceId, exec, exp: Math.floor(Date.now() / 1000) + 90 }),
        }),
      egress: agentEgress({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
      images: objectStore,
      mail: mailFor,
      databases: databasesFor,
      enqueueAlert: staffAlertEnqueuer(maintenanceQueue),
    },
    // AI cards and the handoff summary use the same client: workspace keys, one usage event per call.
    ai: (turn) => aiPort({ llm }, turn),
    summarizeHandoff: modelHandoffSummary({ db, model: llm }),
    keyring,
  };

  const addInbox = inboxEnqueuer(inboxQueue);
  const inboxDeps = {
    db,
    logger,
    keyring,
    egressUrl: config.egressUrl,
    egressToken: config.egressToken.reveal(),
    owner: `${hostname()}:${process.pid}`,
    publish: async (workspaceId: string, event: unknown) => {
      await publisher.publish(inboxEventsChannel(workspaceId), JSON.stringify(event));
    },
    enqueueTurn: turnEnqueuer(turnQueue),
    add: addInbox,
    objectStore,
    understand: fileReader(llm),
  };
  const turnDone = turnFollowUp({ db, logger, enqueueTurn: turnEnqueuer(turnQueue) });
  const inboxWake = inboxTurnFollowUp({ db, add: addInbox, logger });

  const running = startWorkers({
    redisUrl,
    queues: config.queues,
    processors: {
      eval: evalProcessor(turnDeps, llm, sandbox),
      inbox: inboxProcessor(inboxDeps),
      turn: turnProcessor(turnDeps),
      maintenance: maintenanceProcessor(
        {
          db,
          logger,
          enqueueTurn: turnEnqueuer(turnQueue),
          enqueueWebhook: webhooks.now,
        },
        // Scheduled knowledge base re-sync (task 8.5): finds due sources and adds kb-sync jobs.
        {
          [STAFF_ALERT_JOB]: staffAlertTask({ db, keyring, mail: mailFor, now: () => new Date() }),
          "storage-usage": () => sampleStorageUsage(db, new Date()),
          // ADR-133 §5: uploads nobody sent, and files whose conversation was deleted.
          "inbox-files": async () => {
            const removed = await removeUnusedFiles({ db, objectStore }, new Date());
            if (removed > 0) logger.info({ removed }, "unused inbox files deleted");
          },
          "usage-rollup": () => rollupUsage(db, new Date()),
          "eval-recovery": async () => {
            for (const workspace of await db.platform.select({ id: workspaces.id }).from(workspaces)) {
              for (const runId of await db.withWorkspace(workspace.id, pendingEvalRuns)) {
                await evalQueue.add(
                  "run",
                  { workspaceId: workspace.id, runId },
                  {
                    jobId: runId,
                    attempts: 5,
                    backoff: { type: "exponential", delay: 5_000 },
                    removeOnComplete: true,
                    removeOnFail: true,
                  },
                );
              }
            }
          },
          "kb-resync": () => enqueueDueSyncs({ db, enqueueSync }, new Date()),
          // ADR-090: agents archived longer than the restore window are deleted for good.
          "agent-purge": async () => {
            const purged = await purgeArchivedAgents(db, new Date());
            if (purged > 0) logger.info({ purged }, "archived agents purged");
          },
          "trace-retention": () =>
            maintainTraces(db, objectStore, new Date(), config.traceRetention, () =>
              logger.warn({ code: "trace_payload_delete_failed" }, "trace payload deletion will be retried"),
            ),
        },
      ),
      "kb-ingest": ingestProcessor(
        {
          db,
          objectStore,
          parser,
          // ADR-041 §4: the OCR tier uses the knowledge base's vision model; none set means no OCR.
          ocr: async ({ workspaceId, botId, settings }) => {
            const model = settings.ocrModel;
            if (!model) return undefined;
            return visionOcr(async (input) =>
              llm.readImage({ ...input, model, purpose: "kb_ocr", context: { workspaceId, mode: "live", botId } }),
            );
          },
          embed: ingestEmbedder(llm),
          contextualize: ingestContextualizer(llm),
          sharepoint,
          // URL, sitemap and crawl pages are fetched through egress (ADR-020), never directly.
          fetchRemote: async ({ workspaceId, url }) => {
            const res = await egressFor(workspaceId)(url, { "user-agent": CRAWLER_USER_AGENT });
            if (res.status !== 200)
              throw new AppError("source_fetch_failed", { url, message: `the page answered ${res.status}` });
            return { body: res.body, mime: mimeOf(res), name: url };
          },
          enqueue: enqueueIngest,
          logger,
        },
        {
          // ADR-087 §7: at most INGEST_SLOTS stages per workspace at once, leased in Redis.
          slots: workspaceSlots(redisSlotStore(publisher), { limit: INGEST_SLOTS, ttlMs: INGEST_SLOT_TTL_MS }),
          // The stages that do not call a model share a wider pool, so a crawl's pages keep moving.
          workSlots: workspaceSlots(redisSlotStore(publisher), {
            limit: INGEST_WORK_SLOTS,
            ttlMs: INGEST_SLOT_TTL_MS,
            pool: "work",
          }),
        },
      ),
      "kb-sync": syncProcessor({
        db,
        get: egressFor,
        clock: realClock,
        minIntervalMs: KB_LIMITS.crawlMinIntervalMs,
        enqueueIngest,
        logger,
        sharepoint,
        databases: { keyring, objectStore, open: databasesFor },
      }),
      webhook: webhookProcessor({
        db,
        logger,
        sender: egressSender({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal() }),
        keyring,
        scheduleWake: webhooks.at,
      }),
    },
    onCompleted: {
      // A finished turn also wakes the inbox thread it answers, so a reply does not wait for the sweep.
      turn: async (job, result) => {
        await turnDone(job, result);
        await inboxWake(job);
      },
      webhook: webhookFollowUp({ db, logger, enqueueWebhook: webhooks.now }),
    },
    logger,
    concurrency: WORKER_LIMITS.concurrentTurnsPerProcess,
  });

  try {
    await running.ready();
    // One schedule for the whole deployment: upserting by id is idempotent across replicas.
    // The inbox sweep finds receipts, sends, agent replies and snoozes that are due (ADR-114).
    if (config.queues.includes("inbox"))
      await inboxQueue.upsertJobScheduler(
        "inbox-sweep",
        { every: 1_000 },
        { name: "sweep", opts: { removeOnComplete: true, removeOnFail: 20 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "eval-recovery",
        { every: 60_000 },
        { name: "eval-recovery", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "janitor",
        { every: WORKER_LIMITS.janitorIntervalSeconds * 1000 },
        { name: "janitor", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "storage-usage",
        { every: 60 * 60 * 1000 },
        { name: "storage-usage", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "inbox-files",
        { every: 60 * 60 * 1000 },
        { name: "inbox-files", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "usage-rollup",
        { every: 60 * 60 * 1000 },
        { name: "usage-rollup", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "trace-retention",
        { every: 60 * 60 * 1000 },
        { name: "trace-retention", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "agent-purge",
        { every: 60 * 60 * 1000 },
        { name: "agent-purge", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    if (config.queues.includes("maintenance"))
      await maintenanceQueue.upsertJobScheduler(
        "kb-resync",
        { every: KB_LIMITS.resyncScanSeconds * 1000 },
        { name: "kb-resync", opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
  } catch (err) {
    logger.fatal({ err }, "cannot connect to Redis");
    process.exit(1);
  }

  // With no queue to consume (QUEUES naming only unbuilt queues) nothing would keep the event loop
  // alive and the process would exit 0, which an orchestrator restarts in a loop. A service stays up
  // until it is told to stop.
  const keepAlive = running.consuming.length === 0 ? setInterval(() => undefined, 60_000) : undefined;
  if (keepAlive) logger.warn({ idle: running.idle }, "no selected queue has a processor; staying up and idle");

  const stopMetrics = await startMetricsServer(config.metricsPort, async () => {
    for (const queue of [turnQueue, maintenanceQueue, webhookQueue, ingestQueue, syncQueue, evalQueue, inboxQueue]) {
      const counts = await queue.getJobCounts("waiting", "active", "delayed", "failed");
      for (const [status, value] of Object.entries(counts))
        gaugeMetric("wakeel_queue_depth", { queue: queue.name, status }, value);
    }
  });
  const shutdown = async (signal: string) => {
    await stopMetrics();
    logger.info({ signal }, "shutting down; waiting for jobs in flight");
    if (keepAlive) clearInterval(keepAlive);
    await running.close();
    await Promise.all([
      turnQueue.close(),
      maintenanceQueue.close(),
      webhookQueue.close(),
      ingestQueue.close(),
      syncQueue.close(),
      evalQueue.close(),
      inboxQueue.close(),
      publisher.quit(),
      db.close(),
    ]);
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}
