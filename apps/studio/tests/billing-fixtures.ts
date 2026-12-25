import type { Page } from "@playwright/test";
import type {
  BillingClaim,
  BillingOrder,
  PublicPlan,
  WorkspaceBilling,
  WorkspaceResponse,
  WorkspaceSummary,
} from "@wakeel/contracts/browser";
import { FALLBACK_PUBLIC_PLANS } from "@wakeel/contracts/browser";
import { json, problem, WS } from "./agents-fixtures";

/**
 * Mocks for Settings → Billing (ADR-106), registered after `mockAgents` so they win for their own
 * paths. Each scenario is one thing the screen must say: who may pay, whether payments are on, and
 * what the workspace already pays for. No real Polar address is used anywhere.
 */

export type BillingScenario =
  | "unpaid"
  | "viewer"
  | "not-configured"
  | "polar"
  | "polar-ending"
  | "polar-ended"
  | "manual"
  // A running demo (trial) and nothing paid: the plans stay buyable.
  | "demo"
  | "checkout-waiting"
  | "checkout-done"
  // Back from Polar, and Polar already lists the order just paid: its invoice is ready.
  | "checkout-invoice"
  | "checkout-late"
  | "checkout-failed"
  | "yearly-mix"
  // Payments (Polar orders) under a Polar plan.
  | "payments-empty"
  | "payments-loading"
  | "payments-error"
  | "invoice-pending";

export type BillingState = "default" | "empty" | "loading" | "error";

const OWNER_PERMISSIONS = [
  "workspace.read",
  "workspace.update",
  "workspace.delete",
  "member.read",
  "member.invite",
  "member.update_role",
  "member.remove",
  "api_key.read",
  "api_key.create",
  "api_key.revoke",
  "audit.read",
  "usage.read",
  "billing.manage",
  "bot.read",
  "bot.create",
  "bot.update",
  "bot.delete",
  "bot.publish",
  "connection.read",
  "connection.manage",
  "secret.read",
  "secret.write",
  "inbox.manage_channels",
  "crm.configure",
];
const VIEWER_PERMISSIONS = ["workspace.read", "member.read", "bot.read", "connection.read"];

/** The workspace as an owner or a viewer sees it; only `billing.manage` decides the buttons. */
function workspace(rtl: boolean, viewer: boolean): WorkspaceResponse {
  return {
    id: WS,
    name: rtl ? "متجر الواحة" : "Oasis Store",
    slug: "oasis",
    plan: "business",
    region: "default",
    settings: {},
    createdAt: "2026-11-02T09:30:00.000Z",
    updatedAt: "2026-11-02T09:30:00.000Z",
    role: viewer ? "viewer" : "owner",
    permissions: viewer ? VIEWER_PERMISSIONS : OWNER_PERMISSIONS,
  };
}

/** Arabic and mixed copy on the catalogue (design system §6): an Arabic name and code-switching. */
const WORDS: Record<string, { description: string; nameAr: string; descriptionAr: string }> = {
  starter: {
    description: "For a small team putting its first agent to work.",
    nameAr: "البداية",
    descriptionAr: "لفريق صغير يشغّل أول وكيل له على WhatsApp والموقع.",
  },
  business: {
    description: "For a business with several agents and evaluations before each release.",
    nameAr: "الأعمال",
    descriptionAr: "لشركة لديها عدة وكلاء، مع evaluations قبل كل إصدار.",
  },
  agency: {
    description: "For agencies running agents for their clients, under their own brand.",
    nameAr: "الوكالة",
    descriptionAr: "للوكالات التي تشغّل وكلاء لعملائها تحت علامتها التجارية.",
  },
};

function catalogue(scenario: BillingScenario): PublicPlan[] {
  return FALLBACK_PUBLIC_PLANS.map((p) => {
    const plan: PublicPlan = { ...p, ...WORDS[p.key] };
    if (scenario !== "yearly-mix") return plan;
    // Every kind of price on one screen: no yearly price, a normal one, and a yearly quote.
    if (p.key === "starter") return { ...plan, prices: { ...plan.prices, annual: null } };
    if (p.key === "agency")
      return { ...plan, prices: { ...plan.prices, annual: { amountCents: null, contactSales: true } } };
    return plan;
  });
}

const PERIOD_END = new Date("2027-01-10T00:00:00.000Z");

/** The demo runs out a day and a half after the shots' clock. */
const DEMO_ENDS = new Date("2026-12-11T22:00:00.000Z");

function billing(scenario: BillingScenario): WorkspaceBilling {
  const state = paidState(scenario);
  return { ...state, trial: state.trial ?? null };
}

/** Every scenario but `demo` has no demo running, so `trial` is left out there and filled as null. */
function paidState(
  scenario: BillingScenario,
): Omit<WorkspaceBilling, "trial"> & Partial<Pick<WorkspaceBilling, "trial">> {
  const sub = (over: Partial<NonNullable<WorkspaceBilling["subscription"]>>) => ({
    planKey: "business",
    planVersion: 1,
    interval: "monthly" as const,
    status: "active" as const,
    provider: "polar" as const,
    currentPeriodEnd: PERIOD_END,
    cancelAtPeriodEnd: false,
    ...over,
  });
  switch (scenario) {
    case "not-configured":
      return { configured: false, subscription: null };
    case "polar":
    case "checkout-done":
    case "checkout-invoice":
    case "payments-empty":
    case "payments-loading":
    case "payments-error":
    case "invoice-pending":
      return { configured: true, subscription: sub({}) };
    case "polar-ending":
      return { configured: true, subscription: sub({ interval: "annual", cancelAtPeriodEnd: true }) };
    case "polar-ended":
      return {
        configured: true,
        subscription: sub({ status: "cancelled", currentPeriodEnd: new Date("2026-11-10T00:00:00.000Z") }),
      };
    case "demo":
      return { configured: true, subscription: null, trial: { planKey: "business", endsAt: DEMO_ENDS } };
    case "manual":
      return { configured: true, subscription: sub({ planKey: "starter", interval: "annual", provider: null }) };
    default:
      return { configured: true, subscription: null };
  }
}

/**
 * Polar orders, newest first: one of each state the table names. The Arabic set mixes an Arabic
 * product name with Polar's English interval, as a bilingual catalogue would.
 */
function orders(rtl: boolean, scenario: BillingScenario): BillingOrder[] {
  const business = rtl ? "باقة الأعمال (Business) — شهري" : "Business plan, monthly";
  const order = (n: number, createdAt: string, over: Partial<BillingOrder>): BillingOrder => ({
    id: `ord_shot_000${n}`,
    createdAt: new Date(createdAt),
    description: business,
    totalAmount: 20_000,
    refundedAmount: 0,
    currency: "usd",
    status: "paid",
    paid: true,
    invoiceNumber: `WK-2026-000${n}`,
    ...over,
  });
  if (scenario === "checkout-invoice")
    return [order(6, "2026-12-10T09:58:00.000Z", {}), order(4, "2026-11-10T09:12:00.000Z", {})];
  return [
    order(5, "2026-12-10T09:12:00.000Z", { status: "pending", paid: false, invoiceNumber: null }),
    order(4, "2026-11-10T09:12:00.000Z", {}),
    order(3, "2026-10-10T09:12:00.000Z", { refundedAmount: 5_000, status: "partially_refunded" }),
    order(2, "2026-09-10T09:12:00.000Z", {
      description: rtl ? "باقة البداية (Starter) — شهري" : "Starter plan, monthly",
      totalAmount: 4_900,
      refundedAmount: 4_900,
      status: "refunded",
    }),
    order(1, "2026-08-10T09:12:00.000Z", {
      description: rtl ? "باقة البداية (Starter) — شهري" : "Starter plan, monthly",
      totalAmount: 4_900,
    }),
  ];
}

/** A scenario that starts on the return from Polar. */
export const CHECKOUT_RETURN = "?checkout=chk_shot_0001";

/**
 * `GET /v1/plans`, `GET/POST …/billing…` and the workspace. `loading` never answers the billing
 * read, `error` fails it, `empty` has no plans on sale.
 */
export async function mockBilling(page: Page, scenario: BillingScenario, state: BillingState, rtl: boolean) {
  await page.route(`**/v1/workspaces/${WS}`, (route) => json(route, 200, workspace(rtl, scenario === "viewer")));
  // The frame names the plan the workspace is on; keep it the plan this screen shows.
  const paid = billing(scenario);
  const plan = paid.subscription?.planKey ?? paid.trial?.planKey ?? "trial";
  await page.route(`**/v1/workspaces/${WS}/quota`, (route) =>
    json(route, 200, {
      planKey: plan,
      enforced: plan !== "trial",
      period: "2026-12",
      limits: FALLBACK_PUBLIC_PLANS.find((p) => p.key === plan)?.limits ?? null,
      used: { agents: 2, members: 4, storageBytes: 1_048_576, turnsPerMonth: 1240 },
      standing: null,
    }),
  );
  await page.route("**/v1/plans", (route) => json(route, 200, { plans: state === "empty" ? [] : catalogue(scenario) }));
  await page.route(`**/v1/workspaces/${WS}/billing**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (method === "GET" && path.endsWith("/billing")) {
      if (state === "loading") return;
      if (state === "error") return json(route, 500, problem);
      return json(route, 200, billing(scenario));
    }
    if (method === "GET" && path.endsWith("/billing/orders")) {
      if (scenario === "payments-loading") return;
      if (scenario === "payments-error") return json(route, 500, problem);
      return json(route, 200, { orders: scenario === "payments-empty" ? [] : orders(rtl, scenario) });
    }
    if (method === "POST" && path.endsWith("/invoice")) {
      if (scenario === "invoice-pending")
        return json(route, 409, {
          type: "about:blank",
          status: 409,
          code: "billing_invoice_pending",
          title: "The invoice is being prepared",
          fix: "Try again in a minute.",
          requestId: "req_01m9es2j2qzp9vvvrfg07epa10",
        });
      // Never answers: the shot shows the button while the invoice opens.
      return;
    }
    if (method === "POST" && path.endsWith("/checkout")) {
      if (scenario === "checkout-failed")
        return json(route, 502, {
          type: "about:blank",
          status: 502,
          code: "billing_provider_failed",
          title: "The payment provider did not answer",
          fix: "Nothing was charged. Try again in a minute.",
          requestId: "req_01m9es2j2qzp9vvvrfg07epa09",
        });
      // Never answers: the shot shows the button while the checkout opens.
      return;
    }
    return route.fallback();
  });
}

// Pay first, then sign up: /billing/welcome (ADR-106 amendment 9) ---------------------------------------

export type WelcomeScenario =
  | "signed-out"
  | "loading"
  | "error"
  | "waiting"
  | "late"
  | "ready-none"
  | "ready-one"
  | "ready-two"
  | "claim-error"
  | "none"
  | "claimed";

const OWNED: WorkspaceSummary[] = [
  { id: WS, name: "Oasis Store", slug: "oasis", role: "owner", access: "all" },
  {
    id: "ws_01m7a256m0a13warwhczsjhx9h",
    name: "Oasis Wholesale and Distribution Partners",
    slug: "oasis-wholesale",
    role: "owner",
    access: "all",
  },
];
const OWNED_AR: WorkspaceSummary[] = [
  { id: WS, name: "متجر الواحة", slug: "oasis", role: "owner", access: "all" },
  {
    id: "ws_01m7a256m0a13warwhczsjhx9h",
    name: "الواحة للجملة Wholesale",
    slug: "oasis-wholesale",
    role: "owner",
    access: "all",
  },
];
/** A workspace the buyer only builds in: never offered, and the page says why. */
const NOT_OWNED: WorkspaceSummary = {
  id: "ws_01m7a256m0a13warwhczsjhx9j",
  name: "Nile Clinics",
  slug: "nile-clinics",
  role: "builder",
  access: "all",
};

function welcomeWorkspaces(scenario: WelcomeScenario, rtl: boolean): WorkspaceSummary[] {
  const owned = rtl ? OWNED_AR : OWNED;
  if (scenario === "ready-none") return [];
  if (scenario === "ready-one" || scenario === "claim-error") return [owned[0] as WorkspaceSummary];
  return [...owned, NOT_OWNED];
}

function claimFor(scenario: WelcomeScenario): BillingClaim {
  const plan = { planKey: "business", interval: "monthly" as const };
  switch (scenario) {
    case "waiting":
    case "late":
      return { state: "waiting", ...plan };
    case "none":
      return { state: "none" };
    case "claimed":
      return { state: "claimed", ...plan, workspaceId: WS };
    default:
      return { state: "ready", ...plan };
  }
}

/**
 * `GET /v1/billing/claim`, the buyer's workspaces, the catalogue and the claim itself, registered
 * after `mockApi` (which answers the session, signed in or not). `loading` never answers the claim;
 * `error` fails it; `claim-error` refuses the claim as already used by another workspace.
 */
export async function mockWelcome(page: Page, scenario: WelcomeScenario, rtl: boolean) {
  await page.route("**/v1/plans", (route) => json(route, 200, { plans: catalogue("unpaid") }));
  await page.route("**/v1/workspaces", (route) =>
    route.request().method() === "GET"
      ? json(route, 200, { data: welcomeWorkspaces(scenario, rtl), nextCursor: null })
      : route.fallback(),
  );
  await page.route("**/v1/billing/claim", (route) => {
    if (scenario === "loading") return;
    // Written from the contract's template, as the api writes it, so the Arabic interface translates it.
    if (scenario === "error")
      return json(route, 500, {
        ...problem,
        fix: "Try again. If it continues, contact support with request id req_01m9es2j2qzp9vvvrfg07epa08.",
      });
    return json(route, 200, claimFor(scenario));
  });
  await page.route(`**/v1/workspaces/*/billing/claim`, (route) => {
    if (scenario === "claim-error")
      return json(route, 409, {
        type: "about:blank",
        status: 409,
        code: "billing_claim_taken",
        title: "This purchase is already in use by a workspace",
        fix: "Open that workspace's Billing page, or write to contact@wakeelk.org.",
        requestId: "req_01m9es2j2qzp9vvvrfg07epa11",
      });
    return json(route, 200, billing("polar"));
  });
}
