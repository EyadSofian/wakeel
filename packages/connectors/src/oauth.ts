import { createPrivateKey, sign } from "node:crypto";
import type { CreateIntegrationRequest, ZohoDataCentre } from "@wakeel/contracts";
import { z } from "zod";
import { type HttpPort, jsonOf } from "./http";

const googleEndpoint = "https://oauth2.googleapis.com/token";
const sheetsScope = "https://www.googleapis.com/auth/spreadsheets";
const googleKey = z.object({
  type: z.literal("service_account"),
  client_email: z.email().max(254),
  private_key_id: z.string().min(1).max(200),
  private_key: z.string().min(1).max(10_000),
});
const accessToken = z.object({
  access_token: z.string().min(1).max(8192).regex(/^\S+$/),
  expires_in: z.number().int().positive(),
  token_type: z.string().regex(/^bearer$/i),
});

type ErrorCode = "integration_credentials_rejected" | "integration_unreachable" | "integration_google_key_invalid";
type Failure = { ok: false; code: ErrorCode; provider: string; detail: string };
type Exchanged = { ok: true; accessToken: string; expiresIn: number };
export type CredentialCheck =
  | Failure
  | { ok: true; settings: Record<string, string | number | boolean>; secrets: Record<string, string> };
type SheetsRequest = Extract<CreateIntegrationRequest, { provider: "google_sheets" }>;
type ZohoRequest = Extract<CreateIntegrationRequest, { provider: "zoho_crm" }>;

/** Uses fixed diagnostics because token endpoints can echo submitted data. */
export function credentialsFailure(provider: string, code: ErrorCode, detail: string): Failure {
  return { ok: false, provider, code, detail };
}

function formPost(http: HttpPort, url: string, fields: Record<string, string>) {
  return http({
    url,
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
    timeoutMs: 10_000,
  });
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function googleAssertion(source: string, now: Date) {
  const key = googleKey.parse(JSON.parse(source));
  const material = createPrivateKey(key.private_key);
  if (material.asymmetricKeyType !== "rsa") throw new Error("Expected an RSA key.");
  const iat = Math.floor(now.getTime() / 1000);
  const header = encode({ alg: "RS256", typ: "JWT", kid: key.private_key_id });
  // The uploaded file cannot choose the audience or request domain-wide delegation.
  const payload = encode({ iss: key.client_email, scope: sheetsScope, aud: googleEndpoint, iat, exp: iat + 300 });
  const signed = `${header}.${payload}`;
  const signature = sign("RSA-SHA256", Buffer.from(signed), material).toString("base64url");
  return { credential: key, assertion: `${signed}.${signature}` };
}

async function authenticateSheets(source: string, http: HttpPort, now: Date) {
  const label = "Google Sheets";
  let signed: ReturnType<typeof googleAssertion>;
  try {
    signed = googleAssertion(source, now);
  } catch {
    return credentialsFailure(label, "integration_google_key_invalid", "Download a new service account key.");
  }
  try {
    const response = await formPost(http, googleEndpoint, {
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signed.assertion,
    });
    if (response.status === 429 || response.status >= 500) throw new Error("Token endpoint unavailable.");
    const result = accessToken.safeParse(jsonOf(response));
    if (response.status !== 200 || !result.success) {
      return credentialsFailure(label, "integration_credentials_rejected", "Check the service account key.");
    }
    return {
      ok: true,
      accessToken: result.data.access_token,
      expiresIn: result.data.expires_in,
      credential: signed.credential,
    } as const;
  } catch {
    return credentialsFailure(label, "integration_unreachable", "Try the connection check again.");
  }
}

/** Exchanges a service account key for an access token configured for Sheets only. */
export async function exchangeSheetsToken(
  source: string,
  http: HttpPort,
  now: Date,
): Promise<(Exchanged & { privateKey: string }) | Failure> {
  const result = await authenticateSheets(source, http, now);
  if (!result.ok) return result;
  return {
    ok: true,
    accessToken: result.accessToken,
    expiresIn: result.expiresIn,
    privateKey: result.credential.private_key,
  };
}

const regionHost = (region: ZohoDataCentre) => (region === "ca" ? "accounts.zohocloud.ca" : `accounts.zoho.${region}`);
const apiHosts = (region: ZohoDataCentre) =>
  ["www", "sandbox", "developer"].map((environment) => `https://${environment}.zohoapis.${region}`);
const zohoToken = accessToken.extend({ api_domain: z.string() });

/** Exchanges a regional Self Client refresh token. Only a documented CRM origin for that region may receive it. */
export async function refreshZohoToken(
  r: Pick<ZohoRequest, "dataCentre" | "clientId" | "clientSecret" | "refreshToken">,
  http: HttpPort,
): Promise<(Exchanged & { apiOrigin: string }) | Failure> {
  const label = "Zoho CRM";
  try {
    const response = await formPost(http, `https://${regionHost(r.dataCentre)}/oauth/v2/token`, {
      grant_type: "refresh_token",
      client_id: r.clientId,
      client_secret: r.clientSecret,
      refresh_token: r.refreshToken,
    });
    if (response.status === 429 || response.status >= 500) throw new Error("Token endpoint unavailable.");
    const result = zohoToken.safeParse(jsonOf(response));
    if (response.status !== 200 || !result.success || !apiHosts(r.dataCentre).includes(result.data.api_domain)) {
      return credentialsFailure(
        label,
        "integration_credentials_rejected",
        "Check the data centre and Self Client details.",
      );
    }
    return {
      ok: true,
      accessToken: result.data.access_token,
      expiresIn: result.data.expires_in,
      apiOrigin: result.data.api_domain,
    };
  } catch {
    return credentialsFailure(label, "integration_unreachable", "Try the connection check again.");
  }
}

/** Checks the Google account and keeps only the long-lived signing credentials. */
export async function checkGoogleSheets(r: SheetsRequest, http: HttpPort, now: Date): Promise<CredentialCheck> {
  const exchanged = await authenticateSheets(r.serviceAccountJson, http, now);
  if (!exchanged.ok) return exchanged;
  return {
    ok: true,
    settings: { accountEmail: exchanged.credential.client_email },
    secrets: { serviceAccountJson: JSON.stringify(exchanged.credential) },
  };
}

/** Checks the Zoho Self Client and discards the issued access token. */
export async function checkZoho(r: ZohoRequest, http: HttpPort): Promise<CredentialCheck> {
  const checked = await refreshZohoToken(r, http);
  if (!checked.ok) return checked;
  return {
    ok: true,
    settings: { dataCentre: r.dataCentre },
    secrets: { clientId: r.clientId, clientSecret: r.clientSecret, refreshToken: r.refreshToken },
  };
}

/** Revokes the workspace's Zoho grant without putting credentials in its URL. */
export async function revokeZohoToken(
  r: Pick<ZohoRequest, "dataCentre" | "clientId" | "clientSecret" | "refreshToken">,
  http: HttpPort,
): Promise<{ ok: true } | Failure> {
  try {
    const response = await http({
      url: `https://${regionHost(r.dataCentre)}/oauth/v2/revoke/token`,
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${r.clientId}:${r.clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({ token: r.refreshToken, token_type: "refresh_token" }).toString(),
      timeoutMs: 10_000,
    });
    if (response.status === 200) return { ok: true };
    if (response.status === 400) {
      return credentialsFailure("Zoho CRM", "integration_credentials_rejected", "Zoho refused token revocation.");
    }
  } catch {
    // An unavailable endpoint must leave the connection available to retry.
  }
  return credentialsFailure("Zoho CRM", "integration_unreachable", "Try disconnecting again.");
}
