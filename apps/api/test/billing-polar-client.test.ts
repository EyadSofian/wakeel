import { describe, expect, test } from "vitest";
import { POLAR_API_VERSION, polarHttpClient } from "../src/billing/polar";

/** The REST calls the api makes to Polar (ADR-106 §5), against a recording fetch. */

function recorder(answer: { status: number; body: unknown }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const input = {
  productId: "prod_1",
  externalCustomerId: "ws_01m9jhrgdbebatwnny1v578kpp",
  customerEmail: "owner@example.test",
  customerName: "Owner",
  customerIpAddress: "203.0.113.7",
  metadata: { planKey: "starter", planVersion: 1 },
  successUrl: "https://wakeelk.org/w/ws_1/settings/billing?checkout={CHECKOUT_ID}",
  returnUrl: "https://wakeelk.org/w/ws_1/settings/billing",
};

describe("polarHttpClient", () => {
  test("a checkout goes to production with the token, the API version and promotion codes allowed", async () => {
    const r = recorder({ status: 201, body: { url: "https://polar.sh/checkout/polar_c_1", id: "c1" } });
    const polar = polarHttpClient({ accessToken: "test-token", environment: "production", fetch: r.fetch });
    expect(await polar.createCheckout(input)).toEqual({ url: "https://polar.sh/checkout/polar_c_1" });

    const [call] = r.calls;
    expect(call?.url).toBe("https://api.polar.sh/v1/checkouts/");
    const headers = call?.init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer test-token");
    expect(headers["polar-version"]).toBe(POLAR_API_VERSION);
    expect(JSON.parse(String(call?.init.body))).toEqual({
      products: ["prod_1"],
      external_customer_id: input.externalCustomerId,
      customer_email: input.customerEmail,
      customer_name: "Owner",
      customer_ip_address: "203.0.113.7",
      metadata: input.metadata,
      success_url: input.successUrl,
      return_url: input.returnUrl,
      allow_discount_codes: true,
    });
  });

  test("sandbox uses Polar's sandbox API", async () => {
    const r = recorder({ status: 200, body: { items: [] } });
    const polar = polarHttpClient({ accessToken: "t", environment: "sandbox", fetch: r.fetch });
    expect(await polar.productForPlanPrice("ppr_01m9jhrgdbebatwnny1v578kpp")).toBeUndefined();
    expect(r.calls[0]?.url).toMatch(/^https:\/\/sandbox-api\.polar\.sh\/v1\/products\/\?/);
  });

  test("a failed call is billing_provider_failed and names no token", async () => {
    const failures: unknown[] = [];
    const r = recorder({ status: 500, body: { detail: "boom" } });
    const polar = polarHttpClient({
      accessToken: "secret-token",
      environment: "production",
      fetch: r.fetch,
      onFailure: (f) => failures.push(f),
    });
    await expect(polar.createCheckout(input)).rejects.toMatchObject({ code: "billing_provider_failed" });
    expect(JSON.stringify(failures)).not.toContain("secret-token");
  });

  test("no customer yet: the portal answers undefined", async () => {
    const r = recorder({ status: 404, body: { detail: "not found" } });
    const polar = polarHttpClient({ accessToken: "t", environment: "production", fetch: r.fetch });
    expect(await polar.createPortalSession({ externalCustomerId: "ws_1", returnUrl: "https://wakeelk.org" })).toBe(
      undefined,
    );
  });
});
