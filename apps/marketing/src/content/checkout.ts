import type { Billing } from "./commercial";
import type { LivePrice } from "./live-plans";
import type { Strings } from "./strings";

/**
 * Pay first, sign up after (ADR-077 §6, ADR-106).
 *
 * The pricing sheet asks the api, on its own origin, for a checkout intent: the api answers with
 * Polar's hosted checkout and sets an HttpOnly cookie that lets this browser claim the purchase
 * after it signs up. The site never sees that secret and never touches card details.
 *
 * Kept free of React and the DOM, so the click handler can be tested in plain Node.
 */

export interface CheckoutRequest {
  planKey: string;
  interval: Billing;
}

/** What went wrong, as the api's problem document named it; `code` is null when no problem arrived. */
export interface CheckoutProblem {
  code: string | null;
  /** The api's own title and fix, when it sent them. English: the api does not localise. */
  title: string | null;
  fix: string | null;
}

export interface CheckoutDeps {
  fetch: typeof fetch;
  /** Sends the browser to Polar; `window.location.assign` in the page. */
  assign: (url: string) => void;
}

export const CHECKOUT_INTENTS_PATH = "/v1/billing/checkout-intents";

/** Whether a plan can be bought online for this billing period: it has a fixed price for it. */
export function sellsOnline(price: { monthly: LivePrice; annual: LivePrice | null }, interval: Billing): boolean {
  const p = interval === "monthly" ? price.monthly : price.annual;
  return p !== null && !p.contactSales && p.amountCents !== null;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/**
 * Opens Polar's checkout for one plan and period. On success the browser is sent to Polar and this
 * resolves to null; otherwise it resolves to the problem to show beside the button. It never throws.
 */
export async function openCheckout(request: CheckoutRequest, deps: CheckoutDeps): Promise<CheckoutProblem | null> {
  let res: Response;
  try {
    res = await deps.fetch(CHECKOUT_INTENTS_PATH, {
      method: "POST",
      // Same origin as the api in production: the intent cookie is set for this site.
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json, application/problem+json" },
      body: JSON.stringify({ planKey: request.planKey, interval: request.interval }),
    });
  } catch {
    return { code: null, title: null, fix: null };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Not JSON: a proxy page or an empty answer. Fall through to the generic problem.
  }
  if (res.ok) {
    const url = isObject(body) ? body["url"] : undefined;
    // The contract's BillingRedirect is an https URL; anything else is not followed.
    if (typeof url === "string" && url.startsWith("https://")) {
      deps.assign(url);
      return null;
    }
    return { code: null, title: null, fix: null };
  }
  if (!isObject(body)) return { code: null, title: null, fix: null };
  return { code: text(body["code"]), title: text(body["title"]), fix: text(body["fix"]) };
}

/**
 * The words for a problem. The three codes a visitor can meet here have the site's own copy in both
 * locales (the api's titles name a plan by its lower-case key, and it does not localise). Any other
 * problem shows the api's title and fix in English, and the generic message in Arabic.
 */
export function checkoutMessage(
  problem: CheckoutProblem,
  copy: Strings["pricing"]["checkout"],
  locale: "en" | "ar",
  context: { planName: string; email: string },
): { title: string; fix: string } {
  switch (problem.code) {
    case "billing_not_configured":
      return copy.notConfigured(context.email);
    case "plan_not_for_sale_online":
    case "plan_not_on_sale":
      return copy.notForSale(context.planName);
    case "rate_limited":
      return copy.rateLimited;
  }
  if (locale === "en" && problem.title !== null && problem.fix !== null) {
    return { title: problem.title, fix: problem.fix };
  }
  return copy.failed(context.email);
}
