import { z } from "zod";
import { defineEnv } from "./env";

/**
 * Variables grouped by what needs them. A service spreads the groups it uses into one spec:
 * `loadConfigOrExit({ ...commonEnv, ...databaseEnv, ...apiEnv })`. Add a group in the phase that
 * first needs it (object store in Phase 8, sandbox runtime flag in Phase 3).
 */

export const commonEnv = defineEnv({
  nodeEnv: {
    env: "NODE_ENV",
    schema: z.enum(["development", "test", "production"]).default("development"),
    description: "One of development, test or production.",
  },
  logLevel: {
    env: "LOG_LEVEL",
    schema: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    description: "One of fatal, error, warn, info, debug, trace or silent.",
  },
});

export const databaseEnv = defineEnv({
  databaseUrl: {
    env: "DATABASE_URL",
    schema: z.url({ protocol: /^postgres(ql)?$/ }),
    description: "Postgres connection string for the app_rw role, for example postgres://app_rw:…@host:5432/wakeel.",
    secret: true,
  },
});

/** `pnpm db:migrate`: migrations run as app_migrator, which owns every object (ADR-004). */
/**
 * ADR-078 §4: the address that becomes the first Back Office superadmin. Read by `db:migrate` after
 * the migrations; it grants only to a verified account and does nothing until one exists.
 */
export const bootstrapAdminEnv = defineEnv({
  bootstrapAdminEmail: {
    env: "BOOTSTRAP_ADMIN_EMAIL",
    schema: z.email().optional(),
    description: "Email of the first Back Office superadmin. Granted once that account is verified.",
  },
});

export const migratorDatabaseEnv = defineEnv({
  migratorDatabaseUrl: {
    env: "MIGRATOR_DATABASE_URL",
    schema: z.url({ protocol: /^postgres(ql)?$/ }),
    description: "Postgres connection string for the app_migrator role. Used only to apply migrations.",
    secret: true,
  },
});

const rolePassword = z.string().min(16);

/**
 * `pnpm db:bootstrap`: creates the three roles. Needs a superuser (or the managed provider's admin
 * role) once per environment, and again when passwords rotate.
 */
export const bootstrapDatabaseEnv = defineEnv({
  superuserDatabaseUrl: {
    env: "SUPERUSER_DATABASE_URL",
    schema: z.url({ protocol: /^postgres(ql)?$/ }),
    description: "Postgres connection string for a superuser on the target database. Used only by db:bootstrap.",
    secret: true,
  },
  migratorPassword: {
    env: "APP_MIGRATOR_PASSWORD",
    schema: rolePassword,
    description: "Password to set for app_migrator; at least 16 characters.",
    secret: true,
  },
  rwPassword: {
    env: "APP_RW_PASSWORD",
    schema: rolePassword,
    description: "Password to set for app_rw; at least 16 characters.",
    secret: true,
  },
  adminRoPassword: {
    env: "APP_ADMIN_RO_PASSWORD",
    schema: rolePassword,
    description: "Password to set for app_admin_ro; at least 16 characters.",
    secret: true,
  },
});

export const redisEnv = defineEnv({
  redisUrl: {
    env: "REDIS_URL",
    schema: z.url({ protocol: /^rediss?$/ }),
    description: "Redis connection string, for example redis://localhost:6379.",
    secret: true,
  },
});

export const MASTER_KEY_BYTES = 32;

/** Standard base64 with padding: 32 bytes is 43 characters plus one `=`. */
const BASE64_32 = /^[A-Za-z0-9+/]{43}=$/;

export const masterKeyEnv = defineEnv({
  masterKey: {
    env: "MASTER_KEY",
    schema: z
      .string()
      .regex(BASE64_32)
      .transform((s) => new Uint8Array(Buffer.from(s, "base64")))
      .refine((bytes) => bytes.length === MASTER_KEY_BYTES),
    description:
      "32 random bytes encoded as base64; generate one with `openssl rand -base64 32`. Wraps per-row data keys.",
    secret: true,
  },
  masterKeyVersion: {
    env: "MASTER_KEY_VERSION",
    schema: z.coerce.number().int().min(1).default(1),
    description: "Version number of MASTER_KEY, stored with every row it encrypts. Raise it by one when rotating.",
  },
  previousMasterKeys: {
    env: "MASTER_KEYS_PREVIOUS",
    schema: z
      .string()
      .default("")
      .transform((s, ctx) => {
        const out: { version: number; key: Uint8Array }[] = [];
        for (const part of s
          .split(",")
          .map((p) => p.trim())
          .filter((p) => p !== "")) {
          const m = /^(\d+):([A-Za-z0-9+/]{43}=)$/.exec(part);
          if (!m) {
            ctx.addIssue({ code: "custom", message: "use version:base64 pairs separated by commas" });
            return z.NEVER;
          }
          out.push({ version: Number(m[1]), key: new Uint8Array(Buffer.from(m[2] ?? "", "base64")) });
        }
        return out;
      }),
    description:
      "Older master keys still needed to read rows not yet re-wrapped, as version:base64 pairs separated by commas. Empty unless a rotation is in progress.",
    secret: true,
  },
});

export const apiEnv = defineEnv({
  role: {
    env: "ROLE",
    schema: z.enum(["studio", "bridge", "all"]).default("all"),
    description: "Which routes this replica mounts: studio, bridge or all.",
  },
  port: {
    env: "PORT",
    schema: z.coerce.number().int().min(1).max(65_535).default(3000),
    description: "TCP port the HTTP server listens on.",
  },
  host: {
    env: "HOST",
    schema: z.string().min(1).default("127.0.0.1"),
    description: "Interface to listen on. 127.0.0.1 by default; containers set 0.0.0.0.",
  },
  outboundAddress: {
    env: "OUTBOUND_ADDRESS",
    schema: z.union([z.ipv4(), z.ipv6()]).optional(),
    description:
      "The public address egress calls leave from. The Studio shows it to customers whose firewall must allow us (ADR-137).",
  },
});

/** Studio sign-in (task 1.2, ADR-015). */
export const authEnv = defineEnv({
  authSecret: {
    env: "AUTH_SECRET",
    schema: z.string().min(32),
    description:
      "At least 32 random characters; generate with `openssl rand -base64 32`. Signs session cookies and CSRF tokens.",
    secret: true,
  },
  adminAuditIpKey: {
    env: "ADMIN_AUDIT_IP_KEY",
    schema: z.string().min(32).optional(),
    description:
      "At least 32 random characters; generate with `openssl rand -base64 32`. Keys the hash of a caller's address in the Back Office audit trail (ADR-103). Unset: a key is derived from AUTH_SECRET.",
    secret: true,
  },
  studioOrigin: {
    env: "STUDIO_ORIGIN",
    schema: z
      .url({ protocol: /^https?$/ })
      .transform((u) => new URL(u).origin)
      .default("http://127.0.0.1:5173"),
    description: "Origin the Studio is served from, for example https://studio.example.com. Only it may sign in.",
  },
  apiPublicUrl: {
    env: "API_PUBLIC_URL",
    schema: z.url({ protocol: /^https?$/ }).default("http://localhost:3000"),
    description: "Public base URL of the api service, for example https://api.example.com.",
  },
});

/**
 * Transactional email for the account lifecycle (ADR-066 WP4). Every variable is optional: a
 * deployment without them still starts, and the email service reports itself as not ready rather
 * than pretending to send. Verification and password reset are unavailable until they are set.
 */
export const emailEnv = defineEnv({
  resendApiKey: {
    env: "RESEND_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Resend API key. Without it, verification and password-reset email cannot be sent.",
    secret: true,
  },
  emailFrom: {
    env: "AUTH_EMAIL_FROM",
    schema: z.string().min(3).optional(),
    description:
      "Sender for account email, for example Wakeelk <no-reply@wakeelk.org>. Its domain must be verified with the provider.",
  },
  emailReplyTo: {
    env: "AUTH_EMAIL_REPLY_TO",
    schema: z.string().min(3).optional(),
    description: "Optional reply-to address for account email, for example help@wakeelk.org.",
  },
});

/**
 * OAuth providers (ADR-066 §4, ADR-078 §9). Google is the only one: a provider with no
 * credentials is not registered, and the Studio is told which exist so it never draws a button
 * that cannot work. Apple was ruled out of scope; GitHub was removed on 2026-12-10 after its
 * client secret was exposed, and it never had production credentials.
 */
export const oauthEnv = defineEnv({
  googleClientId: {
    env: "GOOGLE_CLIENT_ID",
    schema: z.string().min(1).optional(),
    description: "Google OAuth client id. Both it and the secret are needed for Google sign-in.",
  },
  googleClientSecret: {
    env: "GOOGLE_CLIENT_SECRET",
    schema: z.string().min(1).optional(),
    description: "Google OAuth client secret.",
    secret: true,
  },
  /**
   * Who may create an account from the public site (ADR-078 §9).
   *
   * Defaults to "open": Take a Demo offers Google **and** an email and password, because
   * requiring a Google account turns away anyone who does not have one (owner's decision,
   * 2026-12-11, revising ADR-078 §9).
   *
   * What makes it safe is not the door being narrow but what is behind it: the address must be
   * confirmed before the account can own a workspace or start a trial, the link is single use,
   * resends are capped, and the trial ledger is keyed on a hash of the address as well as the
   * user id. Set "google-only" to close the password path again.
   */
  publicRegistration: {
    env: "PUBLIC_REGISTRATION",
    schema: z.enum(["open", "google-only"]).default("open"),
    description: "Whether the public site may create password accounts. Defaults to open.",
  },
});

/**
 * Platform-managed model keys (ADR-088 §3.1). Wakeelk pays the providers; customers never enter a
 * key. A provider with no variable here offers no models, and the Studio says so. Never logged,
 * returned or traced (CLAUDE.md §9). Read by the api (Architect, Settings → Models) and the worker.
 */
export const platformModelEnv = defineEnv({
  platformAnthropicApiKey: {
    env: "PLATFORM_ANTHROPIC_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Wakeelk's Anthropic API key: every Claude model call uses it.",
    secret: true,
  },
  platformOpenaiApiKey: {
    env: "PLATFORM_OPENAI_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Wakeelk's OpenAI API key: GPT models and the default embedding model use it.",
    secret: true,
  },
  platformGoogleApiKey: {
    env: "PLATFORM_GOOGLE_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Wakeelk's Google AI API key, for Gemini models when the registry offers them.",
    secret: true,
  },
  platformCohereApiKey: {
    env: "PLATFORM_COHERE_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Wakeelk's Cohere API key, for a Cohere reranker when the registry offers one.",
    secret: true,
  },
  platformTeiBaseUrl: {
    env: "PLATFORM_TEI_BASE_URL",
    schema: z.url({ protocol: /^https?$/ }).optional(),
    description: "Address of the platform's text-embeddings-inference reranker. Without it, searches skip reranking.",
  },
  platformTeiApiKey: {
    env: "PLATFORM_TEI_API_KEY",
    schema: z.string().min(1).optional(),
    description: "Bearer token for the platform reranker, if it requires one.",
    secret: true,
  },
});

/** Queues from architecture §11. */
export const QUEUE_NAMES = ["turn", "webhook", "kb-ingest", "kb-sync", "eval", "maintenance", "inbox"] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

const queueList = z
  .string()
  .transform((s) => [
    ...new Set(
      s
        .split(",")
        .map((q) => q.trim())
        .filter((q) => q !== ""),
    ),
  ])
  .superRefine((names, ctx) => {
    if (names.length === 0) ctx.addIssue({ code: "custom", message: "list at least one queue" });
    const unknown = names.filter((n) => !(QUEUE_NAMES as readonly string[]).includes(n));
    if (unknown.length > 0) {
      ctx.addIssue({ code: "custom", message: `unknown queue ${unknown.map((n) => `"${n}"`).join(", ")}` });
    }
  })
  .transform((names) => names as QueueName[]);

function jsonEnv<S extends z.ZodType>(schema: S) {
  return z.string().transform((raw, ctx) => {
    try {
      const result = schema.safeParse(JSON.parse(raw));
      if (result.success) return result.data as z.output<S>;
    } catch {
      // Use the same problem for invalid JSON or an invalid configuration value.
    }
    ctx.addIssue({ code: "custom", message: "Invalid trace configuration." });
    return z.NEVER;
  });
}

export const workerEnv = defineEnv({
  metricsPort: {
    env: "METRICS_PORT",
    schema: z.coerce.number().int().min(1).max(65535).default(9100),
    description: "Private-network Prometheus scrape port for the worker.",
  },
  traceRetention: {
    env: "TRACE_RETENTION_BY_PLAN",
    schema: jsonEnv(z.record(z.string(), z.number().int().positive().max(36500))).default({}),
    description: "Operator JSON map of plan names to span retention in days. Plans without an override use 30 days.",
  },
  tracePiiPatterns: {
    env: "TRACE_PII_PATTERNS",
    schema: jsonEnv(
      z
        .array(z.string().min(1).max(500))
        .max(32)
        .transform((values, ctx) => {
          try {
            return values.map((source) => new RegExp(source, "gu"));
          } catch {
            ctx.addIssue({ code: "custom", message: "Invalid trace redaction pattern." });
            return z.NEVER;
          }
        }),
    ).default([]),
    description: "Operator JSON array of trusted regular expressions used to redact trace values.",
  },

  queues: {
    env: "QUEUES",
    schema: queueList.default([...QUEUE_NAMES]),
    description: `Comma-separated queues this replica consumes, from: ${QUEUE_NAMES.join(", ")}. Unset means all.`,
  },
});

/**
 * Shared by the egress service and its callers (sandbox, worker). Callers send it as a bearer token;
 * the network policy is the first guard, this is the second (ADR-020).
 */
const egressToken = {
  env: "EGRESS_TOKEN",
  schema: z.string().min(32),
  description:
    "At least 32 random characters shared by the egress service and its callers; generate with `openssl rand -base64 32`.",
  secret: true,
} as const;

/**
 * Signs and verifies exec capability tokens (ADR-023 §4). Held by the worker, which mints one per
 * exec, and by egress, which checks them. Never given to the sandbox.
 */
const egressCapabilityKey = {
  env: "EGRESS_CAPABILITY_KEY",
  schema: z.string().min(32),
  description:
    "At least 32 random characters shared by the worker and the egress service to sign exec capability tokens; generate with `openssl rand -base64 32`.",
  secret: true,
} as const;

/** The egress service itself (task 3.1, ADR-020). */
export const egressEnv = defineEnv({
  egressToken,
  egressCapabilityKey,
  egressHost: {
    env: "EGRESS_HOST",
    schema: z.string().min(1).default("127.0.0.1"),
    description: "Interface the egress service listens on. 127.0.0.1 by default; containers set 0.0.0.0.",
  },
  egressPort: {
    env: "EGRESS_PORT",
    schema: z.coerce.number().int().min(1).max(65_535).default(4400),
    description: "TCP port the egress service listens on.",
  },
  egressRatePerMinute: {
    env: "EGRESS_RATE_PER_MINUTE",
    schema: z.coerce.number().int().min(1).default(600),
    description: "Outbound requests one workspace may make per minute through one egress replica, redirects included.",
  },
  egressRateBurst: {
    env: "EGRESS_RATE_BURST",
    schema: z.coerce.number().int().min(1).default(60),
    description: "Requests one workspace may make at once before EGRESS_RATE_PER_MINUTE applies.",
  },
});

/**
 * The turn worker's way to the sandbox (task 4.4): the service URL, and the key it signs each exec's
 * egress capability token with (ADR-023 §4).
 */
export const sandboxClientEnv = defineEnv({
  sandboxUrl: {
    env: "SANDBOX_URL",
    schema: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:4300"),
    description: "Base URL of the sandbox service, for example http://sandbox:4300.",
  },
  egressCapabilityKey,
});

/** Services that send tenant URLs out through egress: sandbox (3.3), worker webhook and KB fetch. */
export const egressClientEnv = defineEnv({
  egressToken,
  egressUrl: {
    env: "EGRESS_URL",
    schema: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:4400"),
    description: "Base URL of the egress service, for example http://egress:4400.",
  },
});

/** The object store (ADR-013, ADR-039): uploads, parsed documents, large trace payloads. */
export const objectStoreEnv = defineEnv({
  s3Endpoint: {
    env: "S3_ENDPOINT",
    schema: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:9000"),
    description: "S3 API address the services use, for example http://object-store:9000.",
  },
  s3PublicEndpoint: {
    env: "S3_PUBLIC_ENDPOINT",
    schema: z.url({ protocol: /^https?$/ }).optional(),
    description: "S3 API address browsers use for presigned uploads and downloads. Defaults to S3_ENDPOINT.",
  },
  s3Region: {
    env: "S3_REGION",
    schema: z.string().min(1).default("us-east-1"),
    description: "S3 region, for example us-east-1.",
  },
  s3Bucket: {
    env: "S3_BUCKET",
    schema: z.string().min(3).max(63),
    description: "Bucket for every tenant's objects, for example wakeel-dev.",
  },
  s3AccessKeyId: {
    env: "S3_ACCESS_KEY_ID",
    schema: z.string().min(1),
    description: "Access key id for the bucket.",
  },
  s3SecretAccessKey: {
    env: "S3_SECRET_ACCESS_KEY",
    schema: z.string().min(1),
    description: "Secret access key for the bucket.",
    secret: true,
  },
});

/** The parser service (task 8.2, ADR-040): internal network only; the worker calls it. */
export const parserClientEnv = defineEnv({
  parserUrl: {
    env: "PARSER_URL",
    schema: z.url({ protocol: /^https?$/ }).default("http://127.0.0.1:4500"),
    description: "Base URL of the parser service, for example http://parser:4500.",
  },
  parserToken: {
    env: "PARSER_TOKEN",
    schema: z.string().min(16),
    description: "Shared token the worker sends to the parser; at least 16 characters.",
    secret: true,
  },
});

/**
 * Taking payments through Polar, the merchant of record (ADR-106). Read by the api only.
 *
 * All optional: without the token and the webhook secret the api starts, the Studio's buy buttons are
 * off, and a checkout answers `billing_not_configured`. One without the other is treated as neither,
 * so a half-finished setup cannot take a payment it would never record. Never logged, returned or
 * traced (CLAUDE.md §9).
 */
export const billingEnv = defineEnv({
  polarAccessToken: {
    env: "POLAR_ACCESS_TOKEN",
    schema: z.string().min(1).optional(),
    description:
      "A Polar organization access token with checkouts:write, customer_sessions:write, products:read, orders:read and subscriptions:read (the daily comparison reads every subscription). Create it in Polar under Settings → Access tokens.",
    secret: true,
  },
  polarWebhookSecret: {
    env: "POLAR_WEBHOOK_SECRET",
    schema: z
      .string()
      .regex(/^whsec_[A-Za-z0-9+/=]{16,}$/, "Expected the secret Polar shows for the endpoint, starting with whsec_")
      .optional(),
    description:
      "The signing secret of the webhook endpoint in Polar (Settings → Webhooks), pointing at <API_PUBLIC_URL>/v1/billing/polar/webhook.",
    secret: true,
  },
  polarEnvironment: {
    env: "POLAR_ENVIRONMENT",
    schema: z.enum(["sandbox", "production"]).default("sandbox"),
    description: "Which Polar the token belongs to: sandbox or production. Each has its own token and endpoint.",
  },
});
