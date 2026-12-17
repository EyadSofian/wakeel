import { CreateIntegrationRequest } from "@wakeel/contracts";
import { type HttpPort, isRecord, jsonOf } from "./http";

type CheckResult =
  | { ok: true; settings: Record<string, string>; secrets: Record<string, string> }
  | {
      ok: false;
      code: "integration_credentials_rejected" | "integration_unreachable";
      provider: "Odoo";
      detail: string;
    };

const fail = (code: "integration_credentials_rejected" | "integration_unreachable", detail: string): CheckResult => ({
  ok: false,
  code,
  provider: "Odoo",
  detail,
});

/** Checks the supplied credentials before saving and identifies fields to seal. */
export async function checkCredentials(
  r: CreateIntegrationRequest,
  { http }: { http: HttpPort },
): Promise<CheckResult> {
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
    return fail("integration_unreachable", "No answer from the address.");
  }
  const body = jsonOf(response);
  if (response.status !== 200 || !isRecord(body) || body["jsonrpc"] !== "2.0") {
    return fail("integration_unreachable", `The address answered ${response.status}, not as Odoo.`);
  }
  if (isRecord(body["error"])) {
    // Provider errors may echo the submitted key. Keep diagnostics in our own words.
    return fail("integration_credentials_rejected", "Check the database, login and API key.");
  }
  const uid = body["result"];
  if (typeof uid !== "number" || !Number.isSafeInteger(uid) || uid < 1) {
    return fail("integration_credentials_rejected", "The login or the API key is wrong.");
  }
  return {
    ok: true,
    settings: { url: r.url, database: r.database, login: r.login },
    secrets: { apiKey: r.apiKey, uid: String(uid) },
  };
}

/** Rebuilds the connection request from its public settings and opened key. */
export function storedRequest(
  name: string,
  settings: Record<string, unknown>,
  secrets: Record<string, string>,
): CreateIntegrationRequest | null {
  const parsed = CreateIntegrationRequest.safeParse({ ...settings, provider: "odoo", name, apiKey: secrets["apiKey"] });
  return parsed.success ? parsed.data : null;
}
