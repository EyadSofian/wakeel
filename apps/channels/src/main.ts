/** channels service entry: public webhooks and the website chat widget (ADR-114). */
import { egressHttp } from "@wakeel/channels";
import {
  authEnv,
  commonEnv,
  databaseEnv,
  egressClientEnv,
  loadConfigOrExit,
  masterKeyEnv,
  objectStoreEnv,
  redisEnv,
} from "@wakeel/config";
import { createDatabase, s3ObjectStore } from "@wakeel/db";
import { createLogger } from "@wakeel/telemetry";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { z } from "zod";
import { buildChannelsApp } from "./server";

const channelsEnv = {
  channelsPort: {
    env: "CHANNELS_PORT",
    schema: z.coerce.number().int().min(1).max(65535).default(4800),
    description: "Port the channel intake listens on.",
  },
  channelsHost: {
    env: "CHANNELS_HOST",
    schema: z.string().default("0.0.0.0"),
    description: "Address the channel intake listens on.",
  },
};

/**
 * The object store, only to sign links to files the staff sent (ADR-133 §2). Optional here: without
 * it the chat still works, and a file is shown by its name.
 */
const fileLinksEnv = {
  s3Endpoint: objectStoreEnv.s3Endpoint,
  s3PublicEndpoint: objectStoreEnv.s3PublicEndpoint,
  s3Region: objectStoreEnv.s3Region,
  s3Bucket: { ...objectStoreEnv.s3Bucket, schema: objectStoreEnv.s3Bucket.schema.optional() },
  s3AccessKeyId: { ...objectStoreEnv.s3AccessKeyId, schema: objectStoreEnv.s3AccessKeyId.schema.optional() },
  s3SecretAccessKey: {
    ...objectStoreEnv.s3SecretAccessKey,
    schema: objectStoreEnv.s3SecretAccessKey.schema.optional(),
  },
};
/** A visitor may come back to a chat the same day; reading it again makes new links. */
const FILE_LINK_SECONDS = 12 * 60 * 60;

const config = loadConfigOrExit({
  ...commonEnv,
  ...databaseEnv,
  ...redisEnv,
  ...masterKeyEnv,
  ...egressClientEnv,
  ...channelsEnv,
  ...fileLinksEnv,
  // ADR-124 §3: the Studio frames the widget preview page; no other site may.
  studioOrigin: authEnv.studioOrigin,
});
if (config) {
  const logger = createLogger({ service: "channels", level: config.logLevel });
  const db = createDatabase({ url: config.databaseUrl, applicationName: "wakeel-channels" });
  try {
    await db.verify();
  } catch (err) {
    logger.fatal({ err }, "refusing to start: the database role can bypass row-level security");
    process.exit(1);
  }
  const redisUrl = config.redisUrl.reveal();
  const connection = { url: redisUrl, maxRetriesPerRequest: null };
  const inboxQueue = new Queue("inbox", { connection });
  const turnQueue = new Queue("turn", { connection });
  const publisher = new Redis(redisUrl);
  const keyring = {
    current: { version: config.masterKeyVersion, key: config.masterKey.reveal() },
    previous: config.previousMasterKeys.reveal(),
  };
  const secretAccessKey = config.s3SecretAccessKey.reveal();
  const files =
    config.s3Bucket && config.s3AccessKeyId && secretAccessKey
      ? s3ObjectStore({
          endpoint: config.s3Endpoint,
          ...(config.s3PublicEndpoint ? { publicEndpoint: config.s3PublicEndpoint } : {}),
          region: config.s3Region,
          bucket: config.s3Bucket,
          accessKeyId: config.s3AccessKeyId,
          secretAccessKey,
        })
      : undefined;
  if (!files) logger.warn("no object store settings: files staff send are shown to visitors by name only");
  const app = buildChannelsApp({
    db,
    studioOrigin: config.studioOrigin,
    keyring,
    enqueueReceipt: async (workspaceId, receiptId) => {
      await inboxQueue.add(
        "receipt",
        { kind: "receipt", workspaceId, receiptId },
        { jobId: `receipt:${receiptId}`, removeOnComplete: true, removeOnFail: 100 },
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
      await publisher.publish(`ws:${workspaceId}:inbox`, JSON.stringify(event));
    },
    // ADR-123: a desk channel's Chatwoot is a tenant address, so it is reached only through egress.
    deskHttp: (workspaceId) =>
      egressHttp({ egressUrl: config.egressUrl, egressToken: config.egressToken.reveal(), workspaceId }),
    ...(files
      ? { signFile: (key, name) => files.presignGet(key, { ttlSeconds: FILE_LINK_SECONDS, downloadName: name }) }
      : {}),
    log: (code, data) => logger.warn({ code, ...data }, "web chat desk"),
  });
  await app.listen({ port: config.channelsPort, host: config.channelsHost });
  logger.info({ port: config.channelsPort }, "channels listening");
  const shutdown = async (signal: string) => {
    logger.info({ signal }, "shutting down");
    await app.close();
    await Promise.allSettled([inboxQueue.close(), turnQueue.close(), publisher.quit(), db.close()]);
    process.exit(0);
  };
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}
