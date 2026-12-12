import { fileURLToPath } from "node:url";
import type { Page, Route } from "@playwright/test";

/**
 * A deterministic api for the Back Office shots. Synthetic people and workspaces only (CLAUDE.md
 * §9: never real customer data). `empty`, `loading` and `error` change every list the same way.
 */
export type MockState = "default" | "empty" | "loading" | "error";

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const problem = {
  type: "about:blank",
  title: "Something went wrong on our side",
  status: 500,
  code: "internal_error",
  fix: "Try again in a minute. If it keeps happening, send us the request id.",
  requestId: "req_01m9shots0000000000000000",
};
const at = (days: number) => new Date(Date.UTC(2026, 11, 10, 9) - days * 86_400_000).toISOString();

const ALL = [
  "overview.read",
  "users.read",
  "workspaces.read",
  "subscriptions.read",
  "subscriptions.grant",
  "plans.read",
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
        userId: "usr_ops",
        roleKey: "support",
        roleName: "Support",
        // Plans and settings are left out so the column shows an unavailable module.
        permissions: ALL.filter((p) => p !== "settings.read"),
        allPermissions: ALL,
      });
    if (state === "loading") return; // never answers
    if (state === "error") return json(route, 500, problem);
    const empty = state === "empty";
    if (path === "/v1/admin/overview")
      return json(route, 200, {
        users: empty ? 0 : 1284,
        verifiedUsers: empty ? 0 : 1102,
        workspaces: empty ? 0 : 436,
        activeTrials: empty ? 0 : 27,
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
              id: `usr_${i}`,
              name,
              email,
              emailVerified: v,
              twoFactorEnabled: tf,
              workspaceCount: n,
              createdAt: at(30 - i * 5),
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
              id: `ws_${i}`,
              name,
              slug,
              plan,
              memberCount: members,
              trialStatus: trial,
              trialEndsAt: ends,
              createdAt: at(60 - i * 10),
            })),
      });
    if (path.startsWith("/v1/admin/workspaces/"))
      return json(route, 200, {
        entitlement: { planKey: "business", source: "trial", trialEndsAt: at(-6) },
        trial: {
          id: "trl_1",
          workspaceId: "ws_0",
          planKey: "business",
          status: "active",
          startedAt: at(8),
          endsAt: at(-6),
          originalEndsAt: at(-6),
          extendedSeconds: 0,
          extensionCount: 0,
        },
        grants: [],
      });
    if (path === "/v1/admin/admins")
      return json(route, 200, {
        roles: [
          {
            id: "rol_1",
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
                id: "adm_1",
                userId: "usr_ops",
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
    if (path === "/v1/admin/audit")
      return json(route, 200, {
        hasMore: false,
        entries: empty
          ? []
          : [
              ["trials.extend", "trial.extend", "ws_0"],
              ["subscriptions.grant", "grant.create", "ws_2"],
              ["admins.write", "admin.grant", null],
            ].map(([permission, action, ws], i) => ({
              id: `aud_${i}`,
              actorUserId: "usr_ops",
              permission,
              action,
              targetType: ws ? "workspace" : "user",
              targetId: ws ?? "usr_4",
              targetWorkspaceId: ws,
              requestId: `req_${i}`,
              createdAt: at(i),
            })),
      });
    return json(route, 404, { ...problem, title: "Not found", status: 404, code: "not_found" });
  });
}
