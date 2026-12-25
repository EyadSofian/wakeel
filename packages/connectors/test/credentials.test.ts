import { describe, expect, it } from "vitest";
import { checkCredentials, storedRequest } from "../src/credentials";
import type { HttpPort, HttpRequest, HttpResponse } from "../src/http";

const noMail = async () => {
  throw new Error("This provider sends no mail.");
};

/**
 * ADR-120 §1a: a connection is saved only after the provider accepted the details. Each check runs
 * against a fake network that records the request, so the tests see exactly what would leave.
 */
function fakeHttp(answer: (r: HttpRequest) => HttpResponse): { http: HttpPort; sent: HttpRequest[] } {
  const sent: HttpRequest[] = [];
  return {
    sent,
    http: async (r) => {
      sent.push(r);
      return answer(r);
    },
  };
}
const json = (status: number, body: unknown): HttpResponse => ({ status, headers: {}, text: JSON.stringify(body) });

describe("Odoo", () => {
  const request = {
    provider: "odoo" as const,
    name: "ERP",
    url: "https://erp.example.test",
    database: "prod",
    login: "bot@example.test",
    apiKey: "key-1",
  };

  it("authenticates over JSON-RPC and keeps the key and uid secret", async () => {
    const { http, sent } = fakeHttp(() => json(200, { jsonrpc: "2.0", id: 1, result: 7 }));
    const result = await checkCredentials(request, { http, mail: noMail, database: noMail });
    expect(result).toEqual({
      ok: true,
      settings: { url: "https://erp.example.test", database: "prod", login: "bot@example.test" },
      secrets: { apiKey: "key-1", uid: "7" },
    });
    expect(sent[0]?.url).toBe("https://erp.example.test/jsonrpc");
    expect(JSON.parse(sent[0]?.body ?? "{}").params).toEqual({
      service: "common",
      method: "authenticate",
      args: ["prod", "bot@example.test", "key-1", {}],
    });
  });

  it("names a wrong login or key", async () => {
    const { http } = fakeHttp(() => json(200, { jsonrpc: "2.0", id: 1, result: false }));
    expect(await checkCredentials(request, { http, mail: noMail, database: noMail })).toMatchObject({
      ok: false,
      code: "integration_credentials_rejected",
    });
  });

  it("keeps provider diagnostics out of customer-visible errors", async () => {
    const { http } = fakeHttp(() => json(200, { jsonrpc: "2.0", id: 1, error: { data: { message: request.apiKey } } }));
    const result = await checkCredentials(request, { http, mail: noMail, database: noMail });
    expect(result).toMatchObject({ ok: false, code: "integration_credentials_rejected" });
    expect(JSON.stringify(result)).not.toContain(request.apiKey);
  });

  it("rechecks only complete stored credentials", () => {
    const { name, url, database, login, apiKey } = request;
    expect(storedRequest("odoo", name, { url, database, login }, { apiKey })).toEqual(request);
    expect(storedRequest("odoo", name, { url }, { apiKey })).toBeNull();
  });

  it("says unreachable when the address does not answer as Odoo", async () => {
    const down = fakeHttp(() => {
      throw new Error("connect ECONNREFUSED");
    });
    expect(await checkCredentials(request, { http: down.http, mail: noMail, database: noMail })).toMatchObject({
      ok: false,
      code: "integration_unreachable",
    });
    const html = fakeHttp(() => ({ status: 404, headers: {}, text: "<html>Not found</html>" }));
    expect(await checkCredentials(request, { http: html.http, mail: noMail, database: noMail })).toMatchObject({
      ok: false,
      code: "integration_unreachable",
    });
  });
});
