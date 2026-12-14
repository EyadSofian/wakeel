import type { Page, Route } from "@playwright/test";
import {
  BUSINESS_V1,
  BUSINESS_V2,
  id,
  json,
  mockApi,
  OPS,
  problem,
  subscription,
  USR,
  userDetail,
  WS,
} from "./mock-api";

/**
 * A stateful api for the Back Office flows: the shots' fixtures, plus the rules the real api
 * enforces on a destructive action (ADR-103 §§3, 5), so a flow sees the same answers in the same
 * order. Synthetic data only (CLAUDE.md §9).
 *
 * - A step-up lasts for the rest of the page's session once `RIGHT_CODE` is accepted.
 * - Five wrong codes stop even the right one (`rate_limited`), as `confirmStepUp` does.
 * - Granting `superadmin` is above the operator's own role (`admin_role_ceiling`).
 *
 * Every request the screens make is recorded, so a flow can check what was sent, not only what
 * the page shows.
 */
export const RIGHT_CODE = "246810";
export const WRONG_CODE = "000000";
const MAX_WRONG = 5;

export interface Sent {
  method: string;
  path: string;
  body: unknown;
  ifMatch: string | undefined;
}

export interface FlowApi {
  sent: Sent[];
  /** Mutations that reached the "server" and changed something (not refusals). */
  applied: string[];
  /** Requests for `path` with `method`. */
  calls(method: string, path: string): Sent[];
}

const refuse = (route: Route, status: number, code: string, title: string, fix: string) =>
  json(route, status, { ...problem, status, code, title, fix });
const stepUpRequired = (route: Route) =>
  refuse(
    route,
    403,
    "admin_step_up_required",
    "Confirm it is you",
    "Enter the code from your authenticator app, then try again.",
  );

export async function flowApi(page: Page): Promise<FlowApi> {
  await mockApi(page, "default");

  let steppedUp = false;
  let wrong = 0;
  let userSuspended = false;
  let sub = subscription(1, WS(1), "business", "active", 60);
  let versions = [BUSINESS_V2, BUSINESS_V1].map((v) => ({ ...v }));
  const admins = [
    {
      id: id("padm", 1),
      userId: OPS,
      email: "layla@ops.example",
      name: "Layla Mansour",
      roleKey: "support",
      roleName: "Support",
      twoFactorEnabled: true,
      grantedAt: "2026-11-01T09:00:00.000Z",
      revokedAt: null as string | null,
      note: "",
    },
    {
      id: id("padm", 2),
      userId: USR(7),
      email: "karim@ops.example",
      name: "Karim Adel",
      roleKey: "support",
      roleName: "Support",
      twoFactorEnabled: true,
      grantedAt: "2026-11-20T09:00:00.000Z",
      revokedAt: null as string | null,
      note: "Night shift",
    },
  ];
  const roles = [
    {
      id: id("arol", 1),
      key: "support",
      name: "Support",
      description: "Reads accounts and workspaces to answer questions.",
      permissions: ["users.read", "workspaces.read"],
      isBuiltin: true,
    },
    {
      id: id("arol", 2),
      key: "superadmin",
      name: "Super administrator",
      description: "Everything, including other administrators.",
      permissions: [],
      isBuiltin: true,
    },
  ];

  const api: FlowApi = {
    sent: [],
    applied: [],
    calls: (method, path) => api.sent.filter((s) => s.method === method && s.path === path),
  };
  const now = () => new Date(Date.UTC(2026, 11, 10, 9)).toISOString();

  await page.route("**/v1/admin/**", async (route) => {
    const request = route.request();
    const method = request.method();
    // The raw path, as sent: a flow checks the screens encoded what they put in it.
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON() as Record<string, unknown> | null;
    if (method !== "GET") api.sent.push({ method, path, body, ifMatch: request.headers()["if-match"] });
    /** A destructive action: refused until the session has stepped up (ADR-103 §5). */
    const guarded = async (apply: () => Promise<void>) => (steppedUp ? apply() : stepUpRequired(route));

    if (path === "/v1/admin/step-up" && method === "POST") {
      if (wrong >= MAX_WRONG)
        return refuse(route, 429, "rate_limited", "Too many requests", "Wait 900 seconds and try again.");
      if ((body as { code: string }).code !== RIGHT_CODE) {
        wrong += 1;
        return refuse(
          route,
          401,
          "two_factor_failed",
          "That two-factor code is not correct",
          "Codes change every 30 seconds. Wait for the next one and try again.",
        );
      }
      steppedUp = true;
      return route.fulfill({ status: 204 });
    }

    // People -----------------------------------------------------------------------------------
    if (path === `/v1/admin/users/${USR(1)}` && method === "GET")
      return json(route, 200, {
        ...userDetail(false),
        suspendedAt: userSuspended ? now() : null,
        suspendedReason: userSuspended ? "Repeated chargebacks on this account." : null,
      });
    const userAction = /^\/v1\/admin\/users\/([^/]+)\/(suspend|unsuspend)$/.exec(path);
    if (userAction && method === "POST")
      return guarded(async () => {
        userSuspended = userAction[2] === "suspend";
        api.applied.push(`user.${userAction[2]}`);
        await route.fulfill({ status: 204 });
      });

    // Administrators -----------------------------------------------------------------------------
    if (path === "/v1/admin/admins" && method === "GET")
      return json(route, 200, { roles, admins: admins.filter((a) => a.revokedAt === null) });
    if (path === "/v1/admin/admins" && method === "POST")
      return guarded(async () => {
        const { userId, roleKey } = body as { userId: string; roleKey: string };
        if (roleKey === "superadmin")
          return refuse(
            route,
            403,
            "admin_role_ceiling",
            "This role is above your own",
            "Ask a super administrator to grant, change or revoke it.",
          );
        const role = roles.find((r) => r.key === roleKey);
        admins.push({
          id: id("padm", 10 + admins.length),
          userId,
          email: "new.admin@ops.example",
          name: "New admin",
          roleKey,
          roleName: role?.name ?? roleKey,
          twoFactorEnabled: true,
          grantedAt: now(),
          revokedAt: null,
          note: "",
        });
        api.applied.push(`admin.grant:${roleKey}`);
        await json(route, 201, { id: id("padm", 10 + admins.length) });
      });
    const revoke = /^\/v1\/admin\/admins\/([^/]+)$/.exec(path);
    if (revoke && method === "DELETE")
      return guarded(async () => {
        const target = admins.find((a) => a.userId === decodeURIComponent(revoke[1] ?? ""));
        if (target) target.revokedAt = now();
        api.applied.push("admin.revoke");
        await route.fulfill({ status: 204 });
      });

    // Subscriptions ------------------------------------------------------------------------------
    if (path === `/v1/admin/workspaces/${WS(1)}` && method === "GET")
      return json(route, 200, {
        entitlement: { planKey: "business", source: "subscription", trialEndsAt: null },
        trial: null,
        grants: [],
        subscription: sub,
      });
    const subAction = /^\/v1\/admin\/subscriptions\/([^/]+)\/(suspend|resume|cancel)$/.exec(path);
    if (subAction && method === "POST") {
      const apply = async () => {
        if (request.headers()["if-match"] !== `"${sub.revision}"`)
          return refuse(
            route,
            412,
            "revision_conflict",
            "Someone changed this first",
            "Reload to see the latest, then try again.",
          );
        const action = subAction[2] as "suspend" | "resume" | "cancel";
        const reason = (body as { reason: string }).reason;
        sub = {
          ...sub,
          status: action === "suspend" ? "suspended" : action === "cancel" ? "cancelled" : "active",
          suspendedAt: action === "suspend" ? now() : null,
          suspendedReason: action === "suspend" ? reason : null,
          cancelledAt: action === "cancel" ? now() : null,
          cancelledReason: action === "cancel" ? reason : null,
          revision: sub.revision + 1,
        };
        api.applied.push(`subscription.${action}`);
        await json(route, 200, sub);
      };
      // Resuming is reversible and asks for no code (ADR-103 §5).
      return subAction[2] === "resume" ? apply() : guarded(apply);
    }

    // Plans --------------------------------------------------------------------------------------
    if (path === "/v1/admin/plans/business" && method === "GET") return json(route, 200, { key: "business", versions });
    const planAction = /^\/v1\/admin\/plans\/versions\/([^/]+)\/(publish|retire)$/.exec(path);
    if (planAction && method === "POST") {
      const target = versions.find((v) => v.id === planAction[1]);
      if (!target) return refuse(route, 404, "plan_not_found", "Not found", "Reload the catalogue.");
      if (planAction[2] === "publish") {
        // Publishing is not a destructive action; it is checked by revision instead.
        if (request.headers()["if-match"] !== `"${target.revision}"`)
          return refuse(route, 412, "revision_conflict", "Someone changed this first", "Reload, then try again.");
        versions = versions.map((v) =>
          v.id === target.id
            ? { ...v, status: "published", publishedAt: now(), revision: v.revision + 1 }
            : v.status === "published"
              ? { ...v, status: "retired", retiredAt: now(), retiredReason: "Superseded by v2." }
              : v,
        );
        api.applied.push("plan.publish");
        return json(
          route,
          200,
          versions.find((v) => v.id === target.id),
        );
      }
      return guarded(async () => {
        versions = versions.map((v) =>
          v.id === target.id
            ? { ...v, status: "retired", retiredAt: now(), retiredReason: (body as { reason: string }).reason }
            : v,
        );
        api.applied.push("plan.retire");
        await json(
          route,
          200,
          versions.find((v) => v.id === target.id),
        );
      });
    }

    return route.fallback();
  });
  return api;
}
