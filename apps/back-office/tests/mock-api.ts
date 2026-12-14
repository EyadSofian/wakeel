import { fileURLToPath } from "node:url";
import type { Page, Route } from "@playwright/test";

/**
 * A deterministic api for the Back Office shots. Synthetic people and workspaces only (CLAUDE.md
 * §9: never real customer data). `empty`, `loading` and `error` change every list the same way.
 */
export type MockState = "default" | "empty" | "loading" | "error";

export const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
export const problem = {
  type: "about:blank",
  title: "Something went wrong on our side",
  status: 500,
  code: "internal_error",
  fix: "Try again in a minute. If it keeps happening, send us the request id.",
  requestId: "req_01m9shots0000000000000000",
};
/** A valid ADR-012 id for `prefix`: the screens parse every response with the contracts' schemas. */
export const id = (prefix: string, n: number) => `${prefix}_01m9jhrgda85jdpatsg9p9x${String(n).padStart(3, "0")}`;
/** The signed-in operator. */
export const OPS = id("usr", 900);
const at = (days: number) => new Date(Date.UTC(2026, 11, 10, 9) - days * 86_400_000).toISOString();

const ALL = [
  "overview.read",
  "users.read",
  "users.write",
  "workspaces.read",
  "subscriptions.read",
  "subscriptions.grant",
  "subscriptions.write",
  "plans.read",
  "plans.write",
  "plans.publish",
  "integrations.read",
  "admins.read",
  "admins.write",
  "audit.read",
  "settings.read",
  "trials.activate",
  "trials.extend",
  "trials.terminate",
];

/** The Studio serves /brand on the shared origin in production; the preview has to be told where it is. */
const BRAND_DIR = fileURLToPath(new URL("../../studio/public/brand/", import.meta.url));

const GB = 1024 ** 3;
let planIds = 0;
type Status = "draft" | "published" | "retired";

/** One catalogue version in the AdminPlan shape (ADR-098). Synthetic, like everything here. */
function plan(
  key: string,
  version: number,
  status: Status,
  name: [string, string | null],
  monthly: number | null,
  annual: number | null,
  limits: Record<string, number | null>,
  extra: { isPublic?: boolean; sortOrder?: number; tier?: string; retiredReason?: string; caps?: string[] } = {},
) {
  const price = (cents: number | null) => ({ amountCents: cents, contactSales: cents === null });
  return {
    // A valid ADR-012 id: the screens parse responses with the contracts' schemas.
    id: `pln_01m9jhrgda85jdpatsg9p9x${String(++planIds).padStart(3, "0")}`,
    key,
    version,
    status,
    revision: 1,
    name: name[0],
    nameAr: name[1],
    description: `${name[0]} plan for the shots.`,
    descriptionAr: name[1] === null ? null : `خطة ${name[1]} للقطات الشاشة.`,
    limits,
    capabilities: {
      agency: extra.caps?.includes("agency") ?? false,
      templates: extra.caps?.includes("templates") ?? false,
      evaluations: extra.caps?.includes("evaluations") ?? false,
      whiteLabel: extra.caps?.includes("whiteLabel") ?? false,
      modelTier: extra.tier ?? "standard",
    },
    isPublic: extra.isPublic ?? true,
    sortOrder: extra.sortOrder ?? 10,
    prices: {
      currency: "USD",
      monthly: price(monthly),
      annual: annual === null && monthly !== null ? null : price(annual),
    },
    publishedAt: status === "draft" ? null : at(40 + version),
    publishedBy: status === "draft" ? null : "usr_ops",
    retiredAt: status === "retired" ? at(5) : null,
    retiredBy: status === "retired" ? "usr_ops" : null,
    retiredReason: extra.retiredReason ?? null,
    createdBy: "usr_ops",
    createdAt: at(60),
    updatedAt: at(2),
  };
}

const LIMITS = {
  starter: { agents: 5, workspaces: 1, members: 5, turnsPerMonth: 10_000, storageBytes: 2 * GB },
  business: { agents: 25, workspaces: 5, members: 15, turnsPerMonth: 25_000, storageBytes: 10 * GB },
  agency: {
    agents: null,
    workspaces: 10,
    members: 25,
    turnsPerMonth: 50_000,
    storageBytes: 25 * GB,
    clientWorkspaces: 10,
    membersPerClientWorkspace: 5,
    customDomains: 1,
    concurrentRuns: 25,
  },
};
export const BUSINESS_V1 = plan("business", 1, "published", ["Business", "الأعمال"], 40_000, 456_000, LIMITS.business, {
  sortOrder: 20,
  tier: "advanced",
  caps: ["templates", "evaluations"],
});
export const BUSINESS_V2 = plan(
  "business",
  2,
  "draft",
  ["Business", "الأعمال"],
  45_000,
  513_000,
  { ...LIMITS.business, members: 20 },
  {
    sortOrder: 20,
    tier: "advanced",
    caps: ["templates", "evaluations"],
  },
);
export const STARTER = plan("starter", 1, "published", ["Starter", "البداية"], 20_000, 228_000, LIMITS.starter);
export const AGENCY = plan("agency", 1, "published", ["Agency", "الوكالات"], 60_000, 684_000, LIMITS.agency, {
  sortOrder: 30,
  tier: "premium",
  caps: ["agency", "templates", "evaluations", "whiteLabel"],
});
export const ENTERPRISE = plan("enterprise", 1, "published", ["Enterprise", null], null, null, LIMITS.agency, {
  isPublic: false,
  sortOrder: 40,
  tier: "premium",
});
export const PILOT = plan("pilot_2025", 1, "retired", ["Pilot 2025", "تجربة 2025"], 0, null, LIMITS.starter, {
  isPublic: false,
  sortOrder: 90,
  retiredReason: "The pilot programme ended.",
});
const family = (published: object | null, draft: object | null, latest: object, versionCount: number) => ({
  key: (latest as { key: string }).key,
  published,
  draft,
  latest,
  versionCount,
});
export const PLAN_FAMILIES = [
  family(STARTER, null, STARTER, 1),
  family(BUSINESS_V1, BUSINESS_V2, BUSINESS_V2, 2),
  family(AGENCY, null, AGENCY, 1),
  family(ENTERPRISE, null, ENTERPRISE, 1),
  family(null, null, PILOT, 1),
];

/**
 * A subscription in the contract's shape (ADR-098 §4). `paid` makes it Polar's (ADR-106), renewing
 * or, with "cancelling", running to the period end and stopping.
 */
export const subscription = (
  n: number,
  workspaceId: string,
  planKey: string,
  status: string,
  endsInDays: number,
  paid?: "renewing" | "cancelling",
) => ({
  id: `sub_01m9jhrgda85jdpatsg9p9x${String(n).padStart(3, "0")}`,
  workspaceId,
  planKey,
  planVersion: 1,
  interval: "monthly",
  status,
  currentPeriodStart: at(30),
  currentPeriodEnd: at(-endsInDays),
  suspendedAt: status === "suspended" ? at(2) : null,
  suspendedReason: status === "suspended" ? "Unpaid invoice INV-2048." : null,
  cancelledAt: status === "cancelled" ? at(1) : null,
  cancelledReason: status === "cancelled" ? "The customer closed the account." : null,
  revision: 2,
  createdAt: at(30),
  updatedAt: at(2),
  provider: paid === undefined ? null : "polar",
  cancelAtPeriodEnd: paid === "cancelling",
});
export const WS = (n: number) => `ws_01m9jhrgda85jdpatsg9p9x${String(n).padStart(3, "0")}`;
const SUBSCRIPTION_ROWS = [
  {
    workspaceId: WS(1),
    workspaceName: "Oasis Store",
    workspaceSlug: "oasis",
    state: "active",
    subscription: subscription(1, WS(1), "business", "active", 60, "renewing"),
    trial: null,
  },
  {
    workspaceId: WS(2),
    workspaceName: "عيادة الرياض",
    workspaceSlug: "riyadh-clinic",
    state: "expiring",
    subscription: subscription(2, WS(2), "starter", "active", 6, "cancelling"),
    trial: null,
  },
  {
    workspaceId: WS(3),
    workspaceName: "Nile Digital",
    workspaceSlug: "nile-digital",
    state: "suspended",
    subscription: subscription(3, WS(3), "agency", "suspended", 20),
    trial: null,
  },
  {
    workspaceId: WS(4),
    workspaceName: "Delta Foods",
    workspaceSlug: "delta-foods",
    state: "trialing",
    subscription: null,
    trial: { planKey: "business", endsAt: at(-1) },
  },
  {
    workspaceId: WS(7),
    workspaceName: "مكتبة الإسكندرية الرقمية",
    workspaceSlug: "alex-library",
    state: "trialing",
    subscription: null,
    trial: { planKey: "starter", endsAt: at(-6) },
  },
  {
    workspaceId: WS(5),
    workspaceName: "Cairo Tutors",
    workspaceSlug: "cairo-tutors",
    state: "lapsed",
    subscription: subscription(5, WS(5), "starter", "active", -20),
    trial: null,
  },
  {
    workspaceId: WS(6),
    workspaceName: "Old pilot workspace with a long name for the shots",
    workspaceSlug: "old-pilot",
    state: "none",
    subscription: null,
    trial: null,
  },
];

/** Polar orders in the BillingOrder shape, newest first: paid, partly refunded and refunded. */
const ORDERS = [
  ["Business plan, monthly", 40_000, 0, "paid", "WK-2026-0042"],
  ["Business plan, monthly", 40_000, 10_000, "partially_refunded", "WK-2026-0031"],
  ["Starter plan, monthly", 20_000, 20_000, "refunded", "WK-2026-0017"],
].map(([description, total, refunded, status, invoice], i) => ({
  id: `ord_shots_${i}`,
  createdAt: at(i * 30),
  description,
  totalAmount: total,
  refundedAmount: refunded,
  currency: "usd",
  status,
  paid: true,
  invoiceNumber: invoice,
}));

export const USR = (n: number) => `usr_01m9jhrgda85jdpatsg9p9x${String(n).padStart(3, "0")}`;
/** One person in the AdminUserDetail shape (ADR-098 §5). `suspended` shows the suspended state. */
export const userDetail = (suspended: boolean) => ({
  id: USR(suspended ? 2 : 1),
  email: suspended ? "omar@nile.example" : "nour@oasis.example",
  name: suspended ? "Omar Fathy" : "نور حسن",
  emailVerified: true,
  twoFactorEnabled: !suspended,
  createdAt: at(90),
  lastSignInAt: suspended ? at(12) : at(0),
  suspendedAt: suspended ? at(3) : null,
  suspendedReason: suspended ? "Chargeback dispute CB-311 under review." : null,
  isAdmin: false,
  signInMethods: suspended ? ["password"] : ["password", "google"],
  liveSessions: suspended ? 0 : 2,
  workspaces: [
    { id: WS(1), name: "Oasis Store", slug: "oasis", role: "owner", plan: "business" },
    { id: WS(2), name: "عيادة الرياض", slug: "riyadh-clinic", role: "builder", plan: "starter" },
  ],
});

export async function mockApi(page: Page, state: MockState): Promise<void> {
  await page.route("**/brand/**", (route) =>
    route.fulfill({ path: `${BRAND_DIR}${new URL(route.request().url()).pathname.split("/brand/")[1]}` }),
  );
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === "/v1/auth/session")
      return json(route, 200, { csrfToken: "csrf", user: { name: "Layla Mansour", email: "layla@ops.example" } });
    if (path === "/v1/admin/me")
      return json(route, 200, {
        userId: OPS,
        roleKey: "support",
        roleName: "Support",
        permissions: ALL,
        allPermissions: ALL,
      });
    // ADR-103 §5: suspending asks for a step-up first; "000000" stands for a wrong code.
    if (path === `/v1/admin/users/${USR(1)}/suspend`)
      return json(route, 403, {
        ...problem,
        title: "Confirm it is you",
        status: 403,
        code: "admin_step_up_required",
        fix: "Enter the code from your authenticator app, then try again.",
      });
    if (path === "/v1/admin/step-up")
      return (route.request().postDataJSON() as { code: string }).code === "000000"
        ? json(route, 401, {
            ...problem,
            title: "That two-factor code is not correct",
            status: 401,
            code: "two_factor_failed",
            fix: "Codes change every 30 seconds. Wait for the next one and try again.",
          })
        : route.fulfill({ status: 204 });
    if (state === "loading") return; // never answers
    if (state === "error") return json(route, 500, problem);
    const empty = state === "empty";
    if (path === "/v1/admin/overview")
      return json(route, 200, {
        users: empty ? 0 : 1284,
        verifiedUsers: empty ? 0 : 1102,
        workspaces: empty ? 0 : 436,
        activeTrials: empty ? 0 : 27,
        paidSubscriptions: empty ? 0 : 12,
        admins: empty ? 0 : 6,
      });
    if (path === "/v1/admin/overview/activity") {
      const days = Array.from({ length: 14 }, (_, i) => at(13 - i).slice(0, 10));
      return json(route, 200, {
        days,
        signups: empty ? days.map(() => 0) : [6, 9, 4, 12, 8, 5, 7, 11, 14, 9, 16, 12, 8, 10],
        workspaces: empty ? days.map(() => 0) : [2, 3, 1, 4, 2, 1, 3, 4, 5, 2, 6, 4, 3, 2],
        plans: empty
          ? []
          : [
              { planKey: "free", workspaces: 248 },
              { planKey: "starter", workspaces: 102 },
              { planKey: "business", workspaces: 71 },
              { planKey: "agency", workspaces: 15 },
            ],
      });
    }
    if (path === `/v1/admin/users/${USR(1)}`) return json(route, 200, userDetail(false));
    if (path === `/v1/admin/users/${USR(2)}`) return json(route, 200, userDetail(true));
    if (path === "/v1/admin/users")
      return json(route, 200, {
        hasMore: !empty,
        users: empty
          ? []
          : [
              ["Nour Hassan", "nour@oasis.example", true, true, 2],
              ["سارة المنصور", "sara@riyadh-clinic.example", true, false, 1],
              ["Omar Fathy", "omar@nile.example", false, false, 0],
              ["Support lead with a very long display name", "support.lead@a.long.domain.example", true, true, 4],
            ].map(([name, email, v, tf, n], i) => ({
              id: id("usr", 100 + i),
              name,
              email,
              emailVerified: v,
              twoFactorEnabled: tf,
              workspaceCount: n,
              createdAt: at(30 - i * 5),
              suspended: i === 2,
              lastSignInAt: i === 2 ? null : at(i),
            })),
      });
    if (path === "/v1/admin/workspaces")
      return json(route, 200, {
        hasMore: false,
        workspaces: empty
          ? []
          : [
              ["Oasis Store", "oasis", "business", 4, "active", at(-6)],
              ["عيادة الرياض", "riyadh-clinic", "starter", 2, null, null],
              ["Nile Digital", "nile-digital", "agency", 9, "expired", at(3)],
            ].map(([name, slug, plan, members, trial, ends], i) => ({
              id: id("ws", 100 + i),
              name,
              slug,
              plan,
              memberCount: members,
              trialStatus: trial,
              trialEndsAt: ends,
              createdAt: at(60 - i * 10),
            })),
      });
    // Payments (ADR-106 amendment 10): ws_0 pays through Polar; ws_off is a platform without
    // payments; ws_payfail's payments fail on their own; every other workspace has paid nothing.
    const orders = /^\/v1\/admin\/workspaces\/([^/]+)\/billing\/orders$/.exec(path);
    if (orders) {
      if (orders[1] === "ws_off")
        return json(route, 503, {
          ...problem,
          title: "Payments are not available yet",
          status: 503,
          code: "billing_not_configured",
          fix: "Contact hello@example.com to subscribe, and we will set up your plan.",
        });
      if (orders[1] === "ws_payfail") return json(route, 500, problem);
      return json(route, 200, { orders: orders[1] === "ws_0" ? ORDERS : [] });
    }
    if (path.startsWith("/v1/admin/workspaces/")) {
      // ws_demo is on a running demo with no subscription; the others have a subscription and their
      // demo converted when they took it.
      const demo = path.endsWith("/ws_demo");
      return json(route, 200, {
        entitlement: { planKey: "business", source: demo ? "trial" : "subscription", trialEndsAt: null },
        trial: {
          id: id("trl", 1),
          workspaceId: WS(1),
          planKey: "business",
          status: demo ? "active" : "converted",
          startedAt: at(8),
          endsAt: at(-1),
          originalEndsAt: at(-1),
          extendedSeconds: demo ? 86_400 : 0,
          extensionCount: demo ? 1 : 0,
        },
        grants: [],
        // Where payments are off, an administrator set the subscription; nobody paid for it.
        subscription: demo
          ? null
          : subscription(1, WS(1), "business", "active", 60, path.endsWith("/ws_off") ? undefined : "renewing"),
      });
    }
    if (path === "/v1/admin/subscriptions") {
      const asked = url.searchParams.get("state");
      const rows = SUBSCRIPTION_ROWS.filter((r) => asked === null || r.state === asked);
      return json(route, 200, { hasMore: false, rows: empty ? [] : rows });
    }
    if (path === "/v1/admin/plans") return json(route, 200, { plans: empty ? [] : PLAN_FAMILIES });
    if (path === "/v1/admin/plans/business")
      return json(route, 200, { key: "business", versions: [BUSINESS_V2, BUSINESS_V1] });
    if (path === "/v1/admin/admins")
      return json(route, 200, {
        roles: [
          {
            id: id("arol", 1),
            key: "support",
            name: "Support",
            description: "Reads accounts and workspaces to answer questions.",
            permissions: ["users.read", "workspaces.read"],
            isBuiltin: true,
          },
        ],
        admins: empty
          ? []
          : [
              {
                id: id("padm", 1),
                userId: OPS,
                email: "layla@ops.example",
                name: "Layla Mansour",
                roleKey: "support",
                roleName: "Support",
                twoFactorEnabled: true,
                grantedAt: at(40),
                revokedAt: null,
                note: "",
              },
            ],
      });
    if (path === "/v1/admin/audit/facets")
      return json(route, 200, {
        actions: empty ? [] : ["admin.grant", "plan.publish", "trial.extend", "user.suspend"],
        actors: empty ? [] : [{ id: OPS, name: "Layla Mansour", email: "layla@ops.example" }],
      });
    if (path === "/v1/admin/audit") {
      const asked = url.searchParams;
      const rows = [
        ["trials.extend", "trial.extend", WS(1)],
        ["subscriptions.grant", "grant.create", WS(2)],
        ["admins.write", "admin.grant", null],
        ["users.write", "user.suspend", null],
      ]
        .map(([permission, action, ws], i) => ({
          id: id("aal", i),
          actorUserId: OPS,
          actorName: "Layla Mansour",
          actorEmail: "layla@ops.example",
          permission,
          action,
          targetType: ws ? "workspace" : "user",
          targetId: ws ?? id("usr", 4),
          targetWorkspaceId: ws,
          requestId: `req_${i}`,
          before: null,
          after: null,
          ipHash: null,
          createdAt: at(i),
        }))
        .filter((e) => !asked.has("action") || e.action === asked.get("action"));
      // "plan.publish" has no entries in the shots: the filtered-with-no-match state.
      const entries = empty ? [] : rows.slice(asked.has("cursor") ? 2 : 0, asked.has("cursor") ? 4 : 2);
      return json(route, 200, { hasMore: !empty && !asked.has("cursor") && rows.length > 2, entries });
    }
    return json(route, 404, { ...problem, title: "Not found", status: 404, code: "not_found" });
  });
}
