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
  /** The workspace id: Polar creates or finds its customer by it. Null for a pay-first checkout. */
  externalCustomerId: string | null;
  /** Prefilled for a signed-in owner; null lets a pay-first buyer type their own. */
  customerEmail: string | null;
  customerName: string | null;
  customerIpAddress: string | null;
  metadata: Record<string, string | number | boolean>;
  successUrl: string;
  returnUrl: string;
}

/** Who a customer call is about: Polar's own customer id, or the workspace id as its external id. */
export type PolarCustomerRef = { customerId: string } | { externalCustomerId: string };

export interface PolarOrder {
  id: string;
  createdAt: string;
  description: string;
  totalAmount: number;
  refundedAmount: number;
  currency: string;
  status: string;
  paid: boolean;
  invoiceNumber: string | null;
  isInvoiceGenerated: boolean;
  customerId: string;
  customerExternalId: string | null;
  /** What an invoice needs; amounts in cents, as Polar reports them. */
  invoice: {
    subtotalAmount: number;
    discountAmount: number;
    taxAmount: number;
    billingName: string | null;
    billingAddress: {
      line1: string | null;
      line2: string | null;
      postalCode: string | null;
      city: string | null;
      state: string | null;
      country: string | null;
    } | null;
    customerName: string | null;
    customerEmail: string | null;
    items: { label: string; amount: number; start: string | null; end: string | null }[];
  };
}

export interface PolarClient {
  /** The live product whose metadata names this plan price, or undefined. */
  productForPlanPrice(planPriceId: string): Promise<PolarProduct | undefined>;
  createCheckout(input: CreateCheckoutInput): Promise<{ url: string }>;
  /** A portal link for the customer, or undefined when Polar has no such customer. */
  createPortalSession(input: PolarCustomerRef & { returnUrl: string }): Promise<{ url: string } | undefined>;
  /** The customer's orders, newest first (at most 100). */
  listOrders(customer: PolarCustomerRef): Promise<PolarOrder[]>;
  getOrder(orderId: string): Promise<PolarOrder | undefined>;
  /** The invoice's URL, asking Polar to generate it first when it does not exist; undefined while it is being made. */
  invoiceUrl(order: PolarOrder): Promise<string | undefined>;
  /** Sets the workspace id as Polar's external id on a customer that has none (a pay-first buyer). */
  linkCustomer(customerId: string, externalId: string): Promise<void>;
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
const Order = z.object({
  id: z.string(),
  created_at: z.string(),
  description: z.string().default(""),
  total_amount: z.number().int(),
  refunded_amount: z.number().int().default(0),
  currency: z.string(),
  status: z.string(),
  paid: z.boolean(),
  invoice_number: z.string().nullable().default(null),
  is_invoice_generated: z.boolean().default(false),
  customer_id: z.string(),
  customer: z
    .object({
      external_id: z.string().nullable().optional(),
      email: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
    })
    .default({ external_id: null }),
  subtotal_amount: z.number().int().default(0),
  discount_amount: z.number().int().default(0),
  tax_amount: z.number().int().default(0),
  billing_name: z.string().nullable().default(null),
  billing_address: z
    .object({
      line1: z.string().nullable().optional(),
      line2: z.string().nullable().optional(),
      postal_code: z.string().nullable().optional(),
      city: z.string().nullable().optional(),
      state: z.string().nullable().optional(),
      country: z.string().nullable().optional(),
    })
    .nullable()
    .default(null),
  items: z
    .array(
      z.object({
        label: z.string(),
        amount: z.number().int(),
        start_timestamp: z.string().nullable().optional(),
        end_timestamp: z.string().nullable().optional(),
      }),
    )
    .default([]),
});
const OrderList = z.object({ items: z.array(Order) });
const Invoice = z.object({ url: z.url({ protocol: /^https$/ }) });

const toOrder = (o: z.infer<typeof Order>): PolarOrder => ({
  id: o.id,
  createdAt: o.created_at,
  description: o.description,
  totalAmount: o.total_amount,
  refundedAmount: o.refunded_amount,
  currency: o.currency,
  status: o.status,
  paid: o.paid,
  invoiceNumber: o.invoice_number,
  isInvoiceGenerated: o.is_invoice_generated,
  customerId: o.customer_id,
  customerExternalId: o.customer.external_id ?? null,
  invoice: {
    subtotalAmount: o.subtotal_amount,
    discountAmount: o.discount_amount,
    taxAmount: o.tax_amount,
    billingName: o.billing_name,
    billingAddress:
      o.billing_address === null
        ? null
        : {
            line1: o.billing_address.line1 ?? null,
            line2: o.billing_address.line2 ?? null,
            postalCode: o.billing_address.postal_code ?? null,
            city: o.billing_address.city ?? null,
            state: o.billing_address.state ?? null,
            country: o.billing_address.country ?? null,
          },
    customerName: o.customer.name ?? null,
    customerEmail: o.customer.email ?? null,
    items: o.items.map((i) => ({
      label: i.label,
      amount: i.amount,
      start: i.start_timestamp ?? null,
      end: i.end_timestamp ?? null,
    })),
  },
});

const customerBody = (ref: PolarCustomerRef) =>
  "customerId" in ref ? { customer_id: ref.customerId } : { external_customer_id: ref.externalCustomerId };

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

  async function call(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<Response> {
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
        ...(input.externalCustomerId ? { external_customer_id: input.externalCustomerId } : {}),
        ...(input.customerEmail ? { customer_email: input.customerEmail } : {}),
        ...(input.customerName ? { customer_name: input.customerName } : {}),
        ...(input.customerIpAddress ? { customer_ip_address: input.customerIpAddress } : {}),
        metadata: input.metadata,
        success_url: input.successUrl,
        return_url: input.returnUrl,
        allow_discount_codes: false,
      });
      return json(res, path, Checkout);
    },

    async createPortalSession(input) {
      const path = "/v1/customer-sessions/";
      const res = await call("POST", path, { ...customerBody(input), return_url: input.returnUrl });
      // Polar answers 404 or 422 when no customer has this external id yet.
      if (res.status === 404 || res.status === 422) return undefined;
      const session = await json(res, path, CustomerSession);
      return { url: session.customer_portal_url };
    },

    async listOrders(customer) {
      const query = new URLSearchParams({ limit: "100", sorting: "-created_at" });
      if ("customerId" in customer) query.set("customer_id", customer.customerId);
      else query.set("external_customer_id", customer.externalCustomerId);
      const list = await json(await call("GET", `/v1/orders/?${query.toString()}`), "/v1/orders/", OrderList);
      return list.items.map(toOrder);
    },

    async getOrder(orderId) {
      const path = `/v1/orders/${encodeURIComponent(orderId)}`;
      const res = await call("GET", path);
      if (res.status === 404 || res.status === 422) return undefined;
      return toOrder(await json(res, "/v1/orders/{id}", Order));
    },

    async invoiceUrl(order) {
      const path = `/v1/orders/${encodeURIComponent(order.id)}/invoice`;
      if (!order.isInvoiceGenerated) {
        const made = await call("POST", path);
        // 202: Polar is generating it. A 409 means it already exists.
        if (!made.ok && made.status !== 409) {
          options.onFailure?.({ path: "/v1/orders/{id}/invoice", status: made.status });
          throw new AppError("billing_provider_failed");
        }
      }
      const res = await call("GET", path);
      if (res.status === 404 || res.status === 409 || res.status === 425) return undefined;
      return (await json(res, "/v1/orders/{id}/invoice", Invoice)).url;
    },

    async linkCustomer(customerId, externalId) {
      const path = `/v1/customers/${encodeURIComponent(customerId)}`;
      const res = await call("PATCH", path, { external_id: externalId });
      if (!res.ok) {
        options.onFailure?.({ path: "/v1/customers/{id}", status: res.status });
        throw new AppError("billing_provider_failed");
      }
    },
  };
}
