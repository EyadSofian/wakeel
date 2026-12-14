import { AppError } from "@wakeel/contracts";
import { z } from "zod";

/**
 * The three calls the api makes to Polar (ADR-106 §5), behind a port so tests use a fake.
 *
 * Plain REST with zod rather than `@polar-sh/sdk`: the SDK needs Node 24 from 1.1 on, and the
 * platform runs Node 22. Request and response fields were read from `@polar-sh/sdk` 1.6.0's types
 * (API version 2026-10) on 2026-12-14. Polar is the platform's provider, not a tenant-supplied URL,
 * so these requests do not go through egress (CLAUDE.md §9). The access token is never logged.
 */

export interface PolarProduct {
  id: string;
  isArchived: boolean;
  recurringInterval: string | null;
  metadata: Record<string, unknown>;
  prices: { amountType: string; priceAmount: number | null; priceCurrency: string | null; isArchived: boolean }[];
}

export interface CreateCheckoutInput {
  productId: string;
  /** The workspace id: Polar creates or finds its customer by it. */
  externalCustomerId: string;
  customerEmail: string;
  customerName: string | null;
  customerIpAddress: string | null;
  metadata: Record<string, string | number | boolean>;
  successUrl: string;
  returnUrl: string;
}

export interface PolarClient {
  /** The live product whose metadata names this plan price, or undefined. */
  productForPlanPrice(planPriceId: string): Promise<PolarProduct | undefined>;
  createCheckout(input: CreateCheckoutInput): Promise<{ url: string }>;
  /** A portal link for the workspace's customer, or undefined when Polar has no such customer. */
  createPortalSession(input: { externalCustomerId: string; returnUrl: string }): Promise<{ url: string } | undefined>;
}

export const POLAR_API_VERSION = "2026-10";

const BASE_URL = { production: "https://api.polar.sh", sandbox: "https://sandbox-api.polar.sh" } as const;

const Product = z.object({
  id: z.string(),
  is_archived: z.boolean(),
  recurring_interval: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  prices: z.array(
    z.object({
      amount_type: z.string(),
      price_amount: z.number().int().nullable().optional(),
      price_currency: z.string().nullable().optional(),
      is_archived: z.boolean().default(false),
    }),
  ),
});
const ProductList = z.object({ items: z.array(Product) });
const Checkout = z.object({ url: z.url({ protocol: /^https$/ }) });
const CustomerSession = z.object({ customer_portal_url: z.url({ protocol: /^https$/ }) });

export interface PolarHttpOptions {
  accessToken: string;
  environment: "sandbox" | "production";
  /** Defaults to the global fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** Told the status and path of a failed call: never the token or the body. */
  onFailure?: (failure: { path: string; status: number | "network" }) => void;
}

export function polarHttpClient(options: PolarHttpOptions): PolarClient {
  const doFetch = options.fetch ?? fetch;
  const base = BASE_URL[options.environment];
  const timeoutMs = options.timeoutMs ?? 10_000;

  async function call(method: "GET" | "POST", path: string, body?: unknown): Promise<Response> {
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${options.accessToken}`,
          accept: "application/json",
          "polar-version": POLAR_API_VERSION,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (cause) {
      options.onFailure?.({ path, status: "network" });
      throw new AppError("billing_provider_failed", {}, { cause });
    }
    return res;
  }

  async function json<T>(res: Response, path: string, schema: z.ZodType<T>): Promise<T> {
    if (!res.ok) {
      options.onFailure?.({ path, status: res.status });
      throw new AppError("billing_provider_failed");
    }
    const parsed = schema.safeParse(await res.json().catch(() => undefined));
    if (!parsed.success) {
      options.onFailure?.({ path, status: res.status });
      throw new AppError("billing_provider_failed");
    }
    return parsed.data;
  }

  return {
    async productForPlanPrice(planPriceId) {
      // Polar filters on metadata; the list is checked again here so a filter that was ignored
      // cannot hand back the wrong product.
      const query = new URLSearchParams({ is_archived: "false", limit: "100" });
      query.set("metadata[planPriceId]", planPriceId);
      const path = `/v1/products/?${query.toString()}`;
      const list = await json(await call("GET", path), "/v1/products/", ProductList);
      const product = list.items.find((p) => !p.is_archived && p.metadata["planPriceId"] === planPriceId);
      if (product === undefined) return undefined;
      return {
        id: product.id,
        isArchived: product.is_archived,
        recurringInterval: product.recurring_interval,
        metadata: product.metadata,
        prices: product.prices.map((p) => ({
          amountType: p.amount_type,
          priceAmount: p.price_amount ?? null,
          priceCurrency: p.price_currency ?? null,
          isArchived: p.is_archived,
        })),
      };
    },

    async createCheckout(input) {
      const path = "/v1/checkouts/";
      const res = await call("POST", path, {
        products: [input.productId],
        external_customer_id: input.externalCustomerId,
        customer_email: input.customerEmail,
        ...(input.customerName ? { customer_name: input.customerName } : {}),
        ...(input.customerIpAddress ? { customer_ip_address: input.customerIpAddress } : {}),
        metadata: input.metadata,
        success_url: input.successUrl,
        return_url: input.returnUrl,
        // Promotion codes are created in Polar (Products → Discounts) and limited there; the price
        // the code applies to is still the catalogue's, checked above.
        allow_discount_codes: true,
      });
      return json(res, path, Checkout);
    },

    async createPortalSession(input) {
      const path = "/v1/customer-sessions/";
      const res = await call("POST", path, {
        external_customer_id: input.externalCustomerId,
        return_url: input.returnUrl,
      });
      // Polar answers 404 or 422 when no customer has this external id yet.
      if (res.status === 404 || res.status === 422) return undefined;
      const session = await json(res, path, CustomerSession);
      return { url: session.customer_portal_url };
    },
  };
}
