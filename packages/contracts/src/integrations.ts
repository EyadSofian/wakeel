import { z } from "zod";
import { IntegrationConnectionId, IsoDateTime } from "./common";

/**
 * Integration connections (ADR-120 §1, §1a): an account of a third-party system linked once per
 * workspace, used by connector cards. The customer brings the API key, which is sealed with the
 * platform keyring.
 * What is returned is the public part: the provider, the name, the settings that are not secret,
 * and the status of the last check.
 */

export const IntegrationProvider = z.enum(["odoo", "google_sheets", "zoho_crm"]);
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

export const CreateIntegrationRequest = z.discriminatedUnion("provider", [
  OdooConnectionRequest,
  GoogleConnectionRequest,
  ZohoConnectionRequest,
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
});
export type IntegrationList = z.infer<typeof IntegrationList>;
