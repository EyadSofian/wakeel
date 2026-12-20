import { describe, expect, test } from "vitest";
import { polarHttpClient } from "../src/billing/polar";

/** Security audit F-06: reading every Polar subscription, page by page, for the daily comparison. */

const sub = (id: string) => ({
  id,
  created_at: "2026-12-01T00:00:00Z",
  modified_at: "2026-12-01T00:00:00Z",
  status: "active",
  recurring_interval: "month",
  current_period_start: "2026-12-01T00:00:00Z",
  current_period_end: "2027-01-01T00:00:00Z",
  cancel_at_period_end: false,
  ends_at: null,
  ended_at: null,
  product_id: "prod_1",
  metadata: {},
  customer: { id: "cus_1", external_id: null, email: "buyer@example.test" },
  product: { id: "prod_1", metadata: {} },
});

const page = (items: unknown[], maxPage: number) =>
  new Response(JSON.stringify({ items, pagination: { total_count: 0, max_page: maxPage } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const client = (answer: (pageNo: number) => Response, seen: URL[]) =>
  polarHttpClient({
    environment: "sandbox",
    accessToken: "test-token",
    fetch: async (url) => {
      const u = new URL(String(url));
      seen.push(u);
      return answer(Number(u.searchParams.get("page")));
    },
  });

describe("listSubscriptions", () => {
  test("reads every page and returns what did not parse by id", async () => {
    const seen: URL[] = [];
    const polar = client((n) => (n === 1 ? page([sub("s1"), sub("s2")], 2) : page([sub("s3"), { id: "s4" }], 2)), seen);
    const result = await polar.listSubscriptions();
    expect(result.items.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(result.unreadable).toEqual(["s4"]);
    expect(seen.map((u) => u.pathname)).toEqual(["/v1/subscriptions/", "/v1/subscriptions/"]);
    expect(seen[0]?.searchParams.get("limit")).toBe("100");
    // Polar answers 422 to a sort it does not list for subscriptions (created_at is not one; found
    // in production on 2026-12-20). started_at is in its SubscriptionSortProperty enum.
    expect(seen[0]?.searchParams.get("sorting")).toBe("started_at");
  });

  test("a failed page fails the whole read rather than reporting a partial list", async () => {
    const polar = client((n) => (n === 1 ? page([sub("s1")], 3) : new Response("", { status: 500 })), []);
    await expect(polar.listSubscriptions()).rejects.toMatchObject({ code: "billing_provider_failed" });
  });

  test("an empty organization is one call", async () => {
    const seen: URL[] = [];
    await expect(client(() => page([], 0), seen).listSubscriptions()).resolves.toEqual({ items: [], unreadable: [] });
    expect(seen).toHaveLength(1);
  });
});
