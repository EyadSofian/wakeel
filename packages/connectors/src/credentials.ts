import { AppError, CreateIntegrationRequest, type IntegrationProvider } from "@wakeel/contracts";
import { type DatabasePort, databaseServer } from "./database";
import { type HttpPort, isRecord, jsonOf } from "./http";
import type { MailPort } from "./mail";
import { type CredentialCheck, checkGoogleSheets, checkZoho, credentialsFailure } from "./oauth";

/** Checks supplied credentials and identifies which fields to seal. */
export async function checkCredentials(
  r: CreateIntegrationRequest,
  {
    http,
    mail,
    database,
    now = () => new Date(),
  }: { http: HttpPort; mail: MailPort; database: DatabasePort; now?: () => Date },
): Promise<CredentialCheck> {
  switch (r.provider) {
    case "email":
      return checkEmail(r, mail);
    case "database":
      return checkDatabase(r, database);
    case "google_sheets":
      return checkGoogleSheets(r, http, now());
    case "zoho_crm":
      return checkZoho(r, http);
    case "odoo":
      return checkOdoo(r, http);
  }
}

/** Signs in to the mail server and leaves, without sending anything (ADR-130 §1). */
async function checkEmail(
  r: Extract<CreateIntegrationRequest, { provider: "email" }>,
  mail: MailPort,
): Promise<CredentialCheck> {
  try {
    await mail({ host: r.host, port: r.port, username: r.username, password: r.password });
  } catch (error) {
    if (error instanceof AppError && error.code === "mail_login_rejected")
      return credentialsFailure(
        "The mail server",
        "integration_credentials_rejected",
        "Check the username and password. Many providers need an app password.",
      );
    return credentialsFailure(
      "The mail server",
      "integration_unreachable",
      "Check the server's name and port. It must accept a secure connection.",
    );
  }
  return {
    ok: true,
    settings: {
      host: r.host,
      port: r.port,
      username: r.username,
      fromEmail: r.fromEmail,
      ...(r.fromName ? { fromName: r.fromName } : {}),
    },
    secrets: { password: r.password },
  };
}

/** Signs in to the database and leaves, without reading anything (ADR-137 §1). */
async function checkDatabase(
  r: Extract<CreateIntegrationRequest, { provider: "database" }>,
  database: DatabasePort,
): Promise<CredentialCheck> {
  try {
    await database(databaseServer(r));
  } catch (error) {
    if (error instanceof AppError && error.code === "database_login_rejected")
      return credentialsFailure(
        "The database",
        "integration_credentials_rejected",
        "Check the username, the password and the database name.",
      );
    return credentialsFailure(
      "The database",
      "integration_unreachable",
      (error instanceof AppError && error.detail) || "Check the address and the port.",
    );
  }
  return {
    ok: true,
    settings: {
      engine: r.engine,
      host: r.host,
      port: r.port,
      ...(r.srv ? { srv: true } : {}),
      database: r.database,
      username: r.username,
      ...(r.certificate ? { ownCertificate: true } : {}),
    },
    secrets: { password: r.password, ...(r.certificate ? { certificate: r.certificate } : {}) },
  };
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
    provider === "email"
      ? {
          ...fields,
          host: settings["host"],
          port: settings["port"],
          username: settings["username"],
          password: secrets["password"],
          fromEmail: settings["fromEmail"],
          ...(settings["fromName"] ? { fromName: settings["fromName"] } : {}),
        }
      : provider === "database"
        ? {
            ...fields,
            engine: settings["engine"],
            host: settings["host"],
            port: settings["port"],
            srv: settings["srv"] ?? false,
            database: settings["database"],
            username: settings["username"],
            password: secrets["password"],
            ...(secrets["certificate"] ? { certificate: secrets["certificate"] } : {}),
          }
        : provider === "google_sheets"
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
