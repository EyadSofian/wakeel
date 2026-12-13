import type { Page } from "@playwright/test";
import type { PublicPlan, WorkspaceBilling, WorkspaceResponse } from "@wakeel/contracts/browser";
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
  | "manual"
  | "checkout-waiting"
  | "checkout-done"
  | "checkout-late"
  | "checkout-failed"
  | "yearly-mix";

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

function billing(scenario: BillingScenario): WorkspaceBilling {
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
      return { configured: true, subscription: sub({}) };
    case "polar-ending":
      return { configured: true, subscription: sub({ interval: "annual", cancelAtPeriodEnd: true }) };
    case "manual":
      return { configured: true, subscription: sub({ planKey: "starter", interval: "annual", provider: null }) };
    default:
      return { configured: true, subscription: null };
  }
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
  const plan = billing(scenario).subscription?.planKey ?? "trial";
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
