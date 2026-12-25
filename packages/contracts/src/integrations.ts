import { z } from "zod";
import { IntegrationConnectionId, IsoDateTime } from "./common";
import { DATABASE_PORTS, DatabaseEngine, DatabaseParameter } from "./database-query";

/**
 * Integration connections (ADR-120 §1, §1a): an account of a third-party system linked once per
 * workspace, used by connector cards. The customer brings the API key, which is sealed with the
 * platform keyring.
 * What is returned is the public part: the provider, the name, the settings that are not secret,
 * and the status of the last check.
 */

export const IntegrationProvider = z.enum(["odoo", "google_sheets", "zoho_crm", "email", "database"]);
export type IntegrationProvider = z.infer<typeof IntegrationProvider>;

export const IntegrationStatus = z.enum(["connected", "error", "expired"]);
export type IntegrationStatus = z.infer<typeof IntegrationStatus>;

const name = z.string().trim().min(1).max(80);
const secret = (max: number) => z.string().trim().min(1).max(max);

/** An https address on the public internet (egress refuses private ones again at call time). */
const httpsUrl = z
  .string()
  .trim()
  .max(300)
  .url()
  .refine(
    (value) => {
      const url = URL.parse(value);
      return url?.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
    },
    { message: "Enter an HTTPS address without credentials, a query or a fragment." },
  )
  .transform((v) => v.replace(/\/+$/, ""));

/** What a builder fills in to connect, per provider. Secrets go to the keyring; the rest is settings. */
const OdooConnectionRequest = z.strictObject({
  provider: z.literal("odoo"),
  name,
  url: httpsUrl,
  database: z.string().trim().min(1).max(120),
  login: z.string().trim().min(1).max(200),
  apiKey: secret(200),
});
export const ZohoDataCentre = z.enum(["com", "eu", "in", "com.au", "jp", "ca", "sa", "uk", "com.cn"]);
export type ZohoDataCentre = z.infer<typeof ZohoDataCentre>;

const GoogleConnectionRequest = z.strictObject({
  provider: z.literal("google_sheets"),
  name,
  serviceAccountJson: secret(12_000),
});

const ZohoConnectionRequest = z.strictObject({
  provider: z.literal("zoho_crm"),
  name,
  dataCentre: ZohoDataCentre,
  clientId: secret(200),
  clientSecret: secret(500),
  refreshToken: secret(1_000),
});

/** Submission ports only: implicit TLS, and STARTTLS (which the gateway requires, never skips). */
export const SMTP_PORTS = [465, 587] as const;
export const SmtpPort = z.union([z.literal(465), z.literal(587)]);
export type SmtpPort = z.infer<typeof SmtpPort>;

/** A mail server's public name. An address literal is refused: its certificate could not be checked. */
export const SmtpHost = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?=.*[a-z])([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/,
    "Enter the server's name, such as smtp.example.com.",
  );

/** A display name in a mail header: one line. */
const headerText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n\0]*$/, "Use one line.");

/** ADR-130 §1: the customer's own mailbox, so mail comes from their address. */
const EmailConnectionRequest = z.strictObject({
  provider: z.literal("email"),
  name,
  host: SmtpHost,
  port: SmtpPort,
  username: z.string().trim().min(1).max(200),
  password: secret(500),
  fromEmail: z.email().max(200),
  fromName: headerText(80).optional(),
});

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}$/;
export const isIpAddress = (host: string): boolean => IPV4.test(host) || host.includes(":");

/** A database server's public name or address. The gateway refuses private ones when it connects. */
export const DatabaseHost = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(
    /^(([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}|\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]*:[0-9a-f:]+)$/,
    "Enter the server's name, such as db.example.com.",
  );

/** ADR-137 §1: a customer's own database. One provider, because everything after the form is the same. */
export const DatabaseConnectionRequest = z
  .strictObject({
    provider: z.literal("database"),
    name,
    engine: DatabaseEngine,
    host: DatabaseHost,
    port: z.number().int().min(1).max(65_535),
    /** MongoDB only: find the servers through DNS, as `mongodb+srv` does; the port is then unused. */
    srv: z.boolean().default(false),
    database: z.string().trim().min(1).max(120),
    username: z.string().trim().min(1).max(200),
    password: secret(500),
    /** The server's own certificate authority, when it is not a public one. */
    certificate: z
      .string()
      .trim()
      .max(20_000)
      .regex(/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/, "Paste the whole certificate, in PEM.")
      .optional(),
  })
  .superRefine((r, ctx) => {
    if (r.srv && r.engine !== "mongodb")
      ctx.addIssue({ code: "custom", path: ["srv"], message: "Only MongoDB finds its servers this way." });
    if (isIpAddress(r.host) && !r.certificate)
      ctx.addIssue({
        code: "custom",
        path: ["certificate"],
        message: "A server given by number needs its certificate here. Otherwise use its name.",
      });
  });
export type DatabaseConnectionRequest = z.infer<typeof DatabaseConnectionRequest>;

const ENGINE_OF_SCHEME: Record<string, DatabaseEngine> = {
  postgres: "postgres",
  postgresql: "postgres",
  mysql: "mysql",
  mariadb: "mysql",
  sqlserver: "sqlserver",
  mssql: "sqlserver",
  mongodb: "mongodb",
  "mongodb+srv": "mongodb",
};

/** Reads a pasted connection string into the form's fields, or undefined when it is not one. */
export function parseDatabaseUrl(
  value: string,
):
  | Pick<DatabaseConnectionRequest, "engine" | "host" | "port" | "srv" | "database" | "username" | "password">
  | undefined {
  const m = /^([a-z+]+):\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^/?,]+)(?:,[^/?]*)?(?:\/([^?]*))?(?:\?.*)?$/i.exec(
    value.trim(),
  );
  const engine = ENGINE_OF_SCHEME[m?.[1]?.toLowerCase() ?? ""];
  if (!m || !engine) return undefined;
  const decode = (text = "") => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const [, host = "", port] = /^(.*?)(?::(\d+))?$/.exec(m[4] ?? "") ?? [];
  return {
    engine,
    host: host.replace(/^\[|\]$/g, "").toLowerCase(),
    port: port ? Number(port) : DATABASE_PORTS[engine],
    srv: m[1]?.toLowerCase() === "mongodb+srv",
    database: decode(m[5]),
    username: decode(m[2]),
    password: decode(m[3]),
  };
}

export const CreateIntegrationRequest = z.discriminatedUnion("provider", [
  OdooConnectionRequest,
  GoogleConnectionRequest,
  ZohoConnectionRequest,
  EmailConnectionRequest,
  DatabaseConnectionRequest,
]);
export type CreateIntegrationRequest = z.infer<typeof CreateIntegrationRequest>;

/** Rename, or replace the credentials (the same fields as connecting, all at once). */
export const UpdateIntegrationRequest = z.strictObject({
  name: name.optional(),
  credentials: CreateIntegrationRequest.optional(),
});
export type UpdateIntegrationRequest = z.infer<typeof UpdateIntegrationRequest>;

/** The non-secret settings shown back to the builder, per provider. */
export const IntegrationSettings = z.object({
  url: z.string().optional(),
  database: z.string().optional(),
  login: z.string().optional(),
  accountEmail: z.email().optional(),
  dataCentre: ZohoDataCentre.optional(),
  host: z.string().optional(),
  port: z.number().int().optional(),
  engine: DatabaseEngine.optional(),
  srv: z.boolean().optional(),
  /** Whether the customer pasted a certificate; it is public, but long. */
  ownCertificate: z.boolean().optional(),
  username: z.string().optional(),
  fromEmail: z.email().optional(),
  fromName: z.string().optional(),
});
export type IntegrationSettings = z.infer<typeof IntegrationSettings>;

export const IntegrationConnection = z.object({
  id: IntegrationConnectionId,
  revision: z.number().int().nonnegative(),
  provider: IntegrationProvider,
  name: z.string(),
  settings: IntegrationSettings,
  status: IntegrationStatus,
  /** Why the last check failed, in words a builder can act on. Never a secret. */
  statusDetail: z.string().nullable(),
  lastCheckedAt: IsoDateTime.nullable(),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type IntegrationConnection = z.infer<typeof IntegrationConnection>;

export const IntegrationListQuery = z.object({
  cursor: IntegrationConnectionId.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const IntegrationList = z.object({
  data: z.array(IntegrationConnection),
  nextCursor: IntegrationConnectionId.nullable(),
  /** The address our calls leave from, for a customer's firewall (ADR-137 §1); null when not set. */
  outboundAddress: z.string().nullable(),
});
export type IntegrationList = z.infer<typeof IntegrationList>;

/** `POST …/integrations/{id}/query`: a builder trying a lookup before saving it (ADR-137 §5). */
export const TryDatabaseQuery = z.strictObject({
  query: z.string().max(8_000),
  parameters: z.array(DatabaseParameter).max(10).default([]),
  values: z.record(z.string(), z.string().max(500)).default({}),
});
export type TryDatabaseQuery = z.input<typeof TryDatabaseQuery>;

const DatabaseCell = z.union([z.string(), z.number(), z.boolean(), z.null()]);
/** Rows as the gateway returns them; `more` says the limit cut the answer. */
export const DatabaseRows = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(DatabaseCell)),
  more: z.boolean(),
});
export type DatabaseRows = z.infer<typeof DatabaseRows>;

/** `GET …/integrations/{id}/tables`: what a query can read, to write it without leaving the page. */
export const DatabaseTables = z.object({
  tables: z.array(z.object({ name: z.string(), columns: z.array(z.object({ name: z.string(), type: z.string() })) })),
  more: z.boolean(),
});
export type DatabaseTables = z.infer<typeof DatabaseTables>;
