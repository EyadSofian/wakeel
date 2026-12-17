import { CreateIntegrationRequest, type IntegrationProvider } from "@wakeel/contracts";
import { type HttpPort, isRecord, jsonOf } from "./http";
import { type CredentialCheck, checkGoogleSheets, checkZoho, credentialsFailure } from "./oauth";

/** Checks supplied credentials and identifies which fields to seal. */
export async function checkCredentials(
  r: CreateIntegrationRequest,
  { http, now = () => new Date() }: { http: HttpPort; now?: () => Date },
): Promise<CredentialCheck> {
  switch (r.provider) {
    case "google_sheets":
      return checkGoogleSheets(r, http, now());
    case "zoho_crm":
      return checkZoho(r, http);
    case "odoo":
      return checkOdoo(r, http);
  }
}

async function checkOdoo(
  r: Extract<CreateIntegrationRequest, { provider: "odoo" }>,
  http: HttpPort,
): Promise<CredentialCheck> {
  let response: Awaited<ReturnType<HttpPort>>;
  try {
    response = await http({
      url: `${r.url}/jsonrpc`,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "call",
        id: 1,
        params: { service: "common", method: "authenticate", args: [r.database, r.login, r.apiKey, {}] },
      }),
      timeoutMs: 10_000,
    });
  } catch {
    return credentialsFailure("Odoo", "integration_unreachable", "No answer from the address.");
  }
  const body = jsonOf(response);
  if (response.status !== 200 || !isRecord(body) || body["jsonrpc"] !== "2.0") {
    return credentialsFailure(
      "Odoo",
      "integration_unreachable",
      `The address answered ${response.status}, not as Odoo.`,
    );
  }
  if (isRecord(body["error"])) {
    // Provider errors may echo the submitted key. Keep diagnostics in our own words.
    return credentialsFailure("Odoo", "integration_credentials_rejected", "Check the database, login and API key.");
  }
  const uid = body["result"];
  if (typeof uid !== "number" || !Number.isSafeInteger(uid) || uid < 1) {
    return credentialsFailure("Odoo", "integration_credentials_rejected", "The login or the API key is wrong.");
  }
  return {
    ok: true,
    settings: { url: r.url, database: r.database, login: r.login },
    secrets: { apiKey: r.apiKey, uid: String(uid) },
  };
}

/** Rebuilds a check request without exposing the opened secrets on public connection data. */
export function storedRequest(
  provider: IntegrationProvider,
  name: string,
  settings: Record<string, unknown>,
  secrets: Record<string, string>,
): CreateIntegrationRequest | null {
  const fields = { provider, name };
  const input =
    provider === "google_sheets"
      ? { ...fields, serviceAccountJson: secrets["serviceAccountJson"] }
      : provider === "zoho_crm"
        ? {
            ...fields,
            dataCentre: settings["dataCentre"],
            clientId: secrets["clientId"],
            clientSecret: secrets["clientSecret"],
            refreshToken: secrets["refreshToken"],
          }
        : {
            ...fields,
            url: settings["url"],
            database: settings["database"],
            login: settings["login"],
            apiKey: secrets["apiKey"],
          };
  const parsed = CreateIntegrationRequest.safeParse(input);
  return parsed.success ? parsed.data : null;
}
