import { BillingCheckoutRequest } from "@wakeel/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { type BuyAction, PlanActions } from "../components/pricing/PricingPlans";
import { LocaleProvider } from "../i18n";
import { CHECKOUT_INTENTS_PATH, type CheckoutDeps, checkoutMessage, openCheckout, sellsOnline } from "./checkout";
import { FALLBACK_PLANS } from "./live-plans";
import { planViews } from "./plan-view";
import { strings } from "./strings";

/** The pay-first click handler (ADR-077 §6): what it sends, where it goes, what it shows. */

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function deps(answer: () => Promise<Response>) {
  const fetch = vi.fn<CheckoutDeps["fetch"]>(answer);
  const assign = vi.fn<CheckoutDeps["assign"]>();
  return { fetch, assign, deps: { fetch, assign } };
}

describe("opening a checkout", () => {
  it("posts the plan key and period to the intent route, same origin, and sends the browser to Polar", async () => {
    const d = deps(async () => json(200, { url: "https://polar.sh/checkout/abc" }));
    const problem = await openCheckout({ planKey: "business", interval: "annual" }, d.deps);

    expect(problem).toBeNull();
    expect(d.fetch).toHaveBeenCalledTimes(1);
    const [path, init] = d.fetch.mock.calls[0] ?? [];
    expect(path).toBe(CHECKOUT_INTENTS_PATH);
    expect(path).toBe("/v1/billing/checkout-intents");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({ planKey: "business", interval: "annual" });
    // What the api parses the body with.
    expect(BillingCheckoutRequest.parse(body)).toEqual(body);
    expect(d.assign).toHaveBeenCalledWith("https://polar.sh/checkout/abc");
  });

  it("returns the problem document's code, title and fix, and goes nowhere", async () => {
    const d = deps(async () =>
      json(503, {
        type: "about:blank",
        status: 503,
        code: "billing_not_configured",
        title: "Payments are not available yet",
        fix: "Contact contact@wakeelk.org to subscribe, and we will set up your plan.",
        requestId: "req_1",
      }),
    );
    const problem = await openCheckout({ planKey: "starter", interval: "monthly" }, d.deps);
    expect(problem).toEqual({
      code: "billing_not_configured",
      title: "Payments are not available yet",
      fix: "Contact contact@wakeelk.org to subscribe, and we will set up your plan.",
    });
    expect(d.assign).not.toHaveBeenCalled();
  });

  it.each([
    ["the network fails", async () => Promise.reject(new TypeError("offline"))],
    ["the answer is not JSON", async () => new Response("<html>bad gateway</html>", { status: 502 })],
    ["a success has no URL", async () => json(200, {})],
    ["a success points somewhere other than https", async () => json(200, { url: "javascript:alert(1)" })],
  ])("returns a generic problem when %s", async (_, answer) => {
    const d = deps(answer);
    const problem = await openCheckout({ planKey: "starter", interval: "monthly" }, d.deps);
    expect(problem).toEqual({ code: null, title: null, fix: null });
    expect(d.assign).not.toHaveBeenCalled();
  });
});

describe("what the visitor reads when it fails", () => {
  const ctx = { planName: "Business", email: "contact@wakeelk.org" };
  const en = strings.en.pricing.checkout;
  const ar = strings.ar.pricing.checkout;

  it("words the codes a visitor can meet in both languages", () => {
    const p = (code: string) => ({ code, title: "x", fix: "y" });
    expect(checkoutMessage(p("billing_not_configured"), en, "en", ctx)).toEqual({
      title: "Payments are not available yet",
      fix: "Write to contact@wakeelk.org to subscribe, and we will set up your plan.",
    });
    expect(checkoutMessage(p("plan_not_for_sale_online"), en, "en", ctx).title).toBe(
      "Business cannot be bought online",
    );
    expect(checkoutMessage(p("rate_limited"), en, "en", ctx).fix).toBe("Wait a few minutes and try again.");
    expect(checkoutMessage(p("plan_not_for_sale_online"), ar, "ar", { ...ctx, planName: "الأعمال" }).title).toBe(
      "لا يمكن شراء باقة الأعمال عبر الإنترنت",
    );
  });

  it("shows any other problem's own title and fix in English, and the generic message in Arabic", () => {
    const other = { code: "internal_error", title: "Something went wrong", fix: "Try again in a minute." };
    expect(checkoutMessage(other, en, "en", ctx)).toEqual({ title: other.title, fix: other.fix });
    expect(checkoutMessage(other, ar, "ar", ctx)).toEqual(ar.failed(ctx.email));
    expect(checkoutMessage({ code: null, title: null, fix: null }, en, "en", ctx).title).toBe("Checkout did not open");
  });
});

describe("the buy buttons", () => {
  const plans = planViews(FALLBACK_PLANS);
  const business = plans.find((p) => p.id === "business");
  if (business === undefined) throw new Error("seeded catalogue has Business");
  const action = (over: Partial<BuyAction> = {}): BuyAction => ({
    onBuy: () => {},
    busy: false,
    opening: false,
    problem: null,
    ...over,
  });
  const render = (locale: "en" | "ar", buy: BuyAction | null) =>
    renderToStaticMarkup(
      <LocaleProvider locale={locale}>
        <PlanActions plan={business} buy={buy} />
      </LocaleProvider>,
    );

  it("offers Buy first and keeps the plan's own call to action second", () => {
    const html = render("en", action());
    expect(html).toContain("Buy Business");
    expect(html.indexOf("Buy Business")).toBeLessThan(html.indexOf("Book a demo"));
    expect(html).toContain('href="/contact/?topic=business"');
    expect(render("ar", action())).toContain("اشترِ باقة الأعمال");
  });

  it("keeps today's call to action alone when the plan is not sold online", () => {
    const html = render("en", null);
    expect(html).not.toContain("Buy");
    expect(html).toContain("Book a demo");
  });

  it("waits with a short label and cannot be pressed twice", () => {
    const html = render("en", action({ busy: true, opening: true }));
    expect(html).toContain("Opening checkout…");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-busy="true"/);
  });

  it("shows a problem's title and fix beside the button", () => {
    const html = render(
      "en",
      action({ problem: { title: "Payments are not available yet", fix: "Write to us to subscribe." } }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("<strong>Payments are not available yet</strong> Write to us to subscribe.");
  });
});

describe("which plans are sold online", () => {
  const fixed = { amountCents: 20_000, contactSales: false };
  const quote = { amountCents: null, contactSales: true };
  it("needs a fixed price for the period on screen", () => {
    expect(sellsOnline({ monthly: fixed, annual: fixed }, "monthly")).toBe(true);
    expect(sellsOnline({ monthly: fixed, annual: fixed }, "annual")).toBe(true);
    expect(sellsOnline({ monthly: fixed, annual: null }, "annual")).toBe(false);
    expect(sellsOnline({ monthly: quote, annual: null }, "monthly")).toBe(false);
  });
});
