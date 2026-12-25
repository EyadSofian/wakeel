import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { checkCredentials, storedRequest } from "../src/credentials";
import type { HttpRequest } from "../src/http";
import { exchangeSheetsToken, revokeZohoToken } from "../src/oauth";

const noMail = async () => {
  throw new Error("This provider sends no mail.");
};

const now = () => new Date("2026-12-10T10:00:00Z");
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const email = "test@fixtures.iam.gserviceaccount.com";
const jsonKey = JSON.stringify({
  type: "service_account",
  client_email: email,
  private_key_id: "fixture-key-id",
  private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
});
const google = { provider: "google_sheets" as const, name: "Sheets", serviceAccountJson: jsonKey };
const zoho = {
  provider: "zoho_crm" as const,
  name: "CRM",
  dataCentre: "eu" as const,
  clientId: "fixture-id",
  clientSecret: "secret-canary",
  refreshToken: "refresh-canary",
};
const answer = (body: unknown, status = 200) =>
  vi.fn(async (_request: HttpRequest) => ({
    headers: {},
    status,
    text: JSON.stringify(body),
  }));

describe("provider credential checks", () => {
  test("Google signs only the Sheets scope and keeps short-lived tokens out of stored credentials", async () => {
    const http = answer({ access_token: "access-canary", token_type: "Bearer", expires_in: 3600 });
    const checked = await checkCredentials(google, { http, mail: noMail, database: noMail, now });
    expect(checked).toMatchObject({ ok: true, settings: { accountEmail: email } });
    expect(JSON.stringify(checked)).not.toContain("access-canary");
    const [sent] = http.mock.calls[0] ?? [];
    expect(sent?.url).toBe("https://oauth2.googleapis.com/token");
    const assertion = new URLSearchParams(sent?.body).get("assertion") ?? "";
    const [header, payload, signature] = assertion.split(".");
    expect(JSON.parse(Buffer.from(payload ?? "", "base64url").toString())).toEqual({
      iss: email,
      scope: "https://www.googleapis.com/auth/spreadsheets",
      aud: sent?.url,
      iat: 1796896800,
      exp: 1796897100,
    });
    expect(
      verify("RSA-SHA256", Buffer.from(`${header}.${payload}`), publicKey, Buffer.from(signature ?? "", "base64url")),
    ).toBe(true);
    if (!checked.ok) throw Error("Expected accepted Google credentials");
    expect(storedRequest("google_sheets", google.name, checked.settings, checked.secrets)).toEqual(google);
  });

  test("exposes only the short-lived Google token to API callers", async () => {
    const http = answer({ access_token: "access-canary", token_type: "Bearer", expires_in: 3600 });
    expect(await exchangeSheetsToken(jsonKey, http, now())).toMatchObject({
      ok: true,
      accessToken: "access-canary",
      expiresIn: 3600,
    });
    expect(await exchangeSheetsToken("{}", http, now())).toMatchObject({
      ok: false,
      code: "integration_google_key_invalid",
    });
  });

  test("Google validates the key locally and ignores token endpoints in uploaded JSON", async () => {
    const http = answer({ error: "secret-canary" }, 400);
    for (const serviceAccountJson of ["not JSON", "{}", jsonKey.replace("PRIVATE KEY", "TOKEN")]) {
      expect(
        await checkCredentials({ ...google, serviceAccountJson }, { http, mail: noMail, database: noMail, now }),
      ).toMatchObject({
        ok: false,
        code: "integration_google_key_invalid",
      });
    }
    expect(http).not.toHaveBeenCalled();
    const withUrl = JSON.stringify({ ...JSON.parse(jsonKey), token_uri: "https://unknown.example.test" });
    const checked = await checkCredentials(
      { ...google, serviceAccountJson: withUrl },
      { http, mail: noMail, database: noMail, now },
    );
    expect(checked).toMatchObject({ ok: false, code: "integration_credentials_rejected" });
    expect(JSON.stringify(checked)).not.toContain("secret-canary");
    expect(http.mock.calls[0]?.[0]?.url).toBe("https://oauth2.googleapis.com/token");
  });

  test("Zoho refreshes through the selected data centre with all credentials in the body", async () => {
    const http = answer({
      access_token: "access-canary",
      expires_in: 3600,
      api_domain: "https://sandbox.zohoapis.eu",
      token_type: "Bearer",
    });
    const checked = await checkCredentials(zoho, { http, mail: noMail, database: noMail, now });
    expect(checked).toMatchObject({ ok: true, settings: { dataCentre: "eu" } });
    expect(JSON.stringify(checked)).not.toContain("access-canary");
    expect(http.mock.calls[0]?.[0]?.url).toBe("https://accounts.zoho.eu/oauth/v2/token");
    const sent = new URLSearchParams(http.mock.calls[0]?.[0]?.body);
    expect(sent.get("refresh_token")).toBe("refresh-canary");
    expect(sent.get("client_secret")).toBe("secret-canary");
    if (!checked.ok) throw Error("Expected accepted Zoho credentials");
    expect(storedRequest("zoho_crm", zoho.name, checked.settings, checked.secrets)).toEqual(zoho);
  });

  test("Zoho rejects missing or wrong-region API domains without echoing provider errors", async () => {
    for (const body of [
      { error: "secret-canary" },
      { access_token: "access-canary", expires_in: 3600, api_domain: "https://www.zohoapis.com", token_type: "Bearer" },
    ]) {
      const checked = await checkCredentials(zoho, { http: answer(body), mail: noMail, database: noMail, now });
      expect(checked).toMatchObject({ ok: false, code: "integration_credentials_rejected" });
      expect(JSON.stringify(checked)).not.toMatch(/secret-canary|access-canary/);
    }
  });
  test("revokes Zoho's grant through the regional endpoint and keeps secrets out of the URL", async () => {
    const http = answer({});
    expect(await revokeZohoToken(zoho, http)).toEqual({ ok: true });
    const [request] = http.mock.calls[0] ?? [];
    expect(request?.url).toBe("https://accounts.zoho.eu/oauth/v2/revoke/token");
    expect(new URLSearchParams(request?.body).get("token")).toBe(zoho.refreshToken);
    expect(request?.headers?.["authorization"]).toBe(
      `Basic ${Buffer.from(`${zoho.clientId}:${zoho.clientSecret}`).toString("base64")}`,
    );
    expect(await revokeZohoToken(zoho, answer({ error: "secret-canary" }, 400))).toMatchObject({
      ok: false,
      code: "integration_credentials_rejected",
    });
    expect(await revokeZohoToken(zoho, answer({}, 500))).toMatchObject({ ok: false, code: "integration_unreachable" });
  });
});
