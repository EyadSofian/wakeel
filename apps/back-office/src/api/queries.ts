import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AdminAuditFacets,
  AdminAuditPage,
  AdminList,
  AdminPlan,
  AdminPlanHistory,
  AdminPlanList,
  AdminUserDetail,
  AdminWorkspaceState,
  BillingOrderList,
  BillingRedirect,
  type CreatePlanRequest,
  type CreateSubscriptionRequest,
  type PlanDraftBody,
  PlatformActivity,
  PlatformOverview,
  PlatformUserList,
  PlatformWorkspaceList,
  type Subscription,
  SubscriptionList,
  type SubscriptionListQuery,
} from "@wakeel/contracts/browser";
import { ApiError, api, apiPath, ifMatch } from "@wakeel/web/api";
import { shouldRetry } from "@wakeel/web/query";
import type { z } from "zod";
import { useStepUpGate } from "../shell/StepUp";
import { keys } from "./keys";

export { type AdminMe, type AdminViewer, useMe } from "./session";

/**
 * Every call the Back Office makes, typed, in one place. Every mutation goes through the step-up
 * gate (ADR-103 §5), so a destructive action refused for a missing code asks for one and repeats.
 *
 * Each answer is parsed with the contract schema the api parsed it with before sending
 * (`@wakeel/contracts`, admin-api.ts), and the types are inferred from those schemas. There is no
 * hand-written copy of a response here to drift: a change to a response is a change to its schema,
 * and dates arrive as `Date`. Ids in a path go through `apiPath`, which encodes each one as a
 * single segment.
 */

const qs = (params: Record<string, string | number | boolean | undefined>): string => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") search.set(k, String(v));
  }
  const s = search.toString();
  return s === "" ? "" : `?${s}`;
};

/** Fetches and parses with the contract schema, so a drifted response fails here and not as a blank cell. */
const read =
  <S extends z.ZodType>(schema: S, path: string) =>
  async (): Promise<z.infer<S>> =>
    schema.parse(await api("GET", path));

/** Per-day sign-ups and workspaces, and workspaces per plan (ADR-092 operator dashboard). */
export const useOverviewActivity = () =>
  useQuery({
    queryKey: keys.overview.activity(),
    queryFn: read(PlatformActivity, "/v1/admin/overview/activity"),
  });

export const useOverview = () =>
  useQuery({ queryKey: keys.overview.summary(), queryFn: read(PlatformOverview, "/v1/admin/overview") });

export const useUsers = (search: string, after?: string) =>
  useQuery({
    queryKey: keys.users.list(search, after),
    queryFn: read(PlatformUserList, `/v1/admin/users${qs({ search, after })}`),
  });

export const useWorkspaces = (search: string, after?: string) =>
  useQuery({
    queryKey: keys.workspaces.list(search, after),
    queryFn: read(PlatformWorkspaceList, `/v1/admin/workspaces${qs({ search, after })}`),
  });

export const useWorkspace = (workspaceId: string) =>
  useQuery({
    queryKey: keys.workspaces.detail(workspaceId),
    queryFn: read(AdminWorkspaceState, apiPath`/v1/admin/workspaces/${workspaceId}`),
  });

/**
 * A workspace's payments through Polar (ADR-106 amendment 10). `billing_not_configured` (503) is
 * an answer, not a failure: payments are off on this platform, so it is not retried.
 */
export const useBillingOrders = (workspaceId: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: keys.workspaces.orders(workspaceId),
    queryFn: async () =>
      BillingOrderList.parse(await api("GET", apiPath`/v1/admin/workspaces/${workspaceId}/billing/orders`)).orders,
    retry: (count, error) => !isBillingOff(error) && shouldRetry(count, error),
  });

/**
 * Opens Polar's invoice for one subscriber's order in a new tab. It is the only invoice: Polar is the
 * seller, and its terms (§10.1) bar Wakeelk from issuing one (ADR-106 amendment 11). The address is
 * short-lived, so it is fetched on the click and never kept; `noopener` keeps Polar's page out.
 */
export const useOrderInvoice = (workspaceId: string) =>
  useMutation({
    mutationFn: async (orderId: string) =>
      BillingRedirect.parse(
        await api(
          "POST",
          `/v1/admin/workspaces/${encodeURIComponent(workspaceId)}/billing/orders/${encodeURIComponent(orderId)}/invoice`,
        ),
      ),
    onSuccess: ({ url }) => {
      window.open(url, "_blank", "noopener");
    },
  });

/** Whether an error says payments are not set up on this platform. */
export const isBillingOff = (error: unknown): boolean =>
  error instanceof ApiError && error.problem.code === "billing_not_configured";

export const useAdmins = (includeRevoked: boolean) =>
  useQuery({
    queryKey: keys.admins.list(includeRevoked),
    queryFn: read(AdminList, `/v1/admin/admins${qs({ includeRevoked })}`),
  });

/** What the audit list can be narrowed by: the api's own query, minus the cursor. */
export interface AuditFilter {
  actorUserId?: string;
  targetWorkspaceId?: string;
  action?: string;
  from?: string;
  to?: string;
}

export const useAudit = (filter: AuditFilter = {}, cursor?: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: keys.audit.list({ ...filter, cursor }),
    queryFn: read(AdminAuditPage, `/v1/admin/audit${qs({ ...filter, cursor })}`),
  });

/** The actions in the log and the people who acted, for the filter boxes. */
export const useAuditFacets = () =>
  useQuery({
    queryKey: keys.audit.facets(),
    queryFn: read(AdminAuditFacets, "/v1/admin/audit/facets"),
    staleTime: 60_000,
  });

/** Invalidates everything a workspace mutation can change, including the overview's counts. */
function useWorkspaceMutation<TVars>(fn: (vars: TVars & { workspaceId: string }) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: (vars: TVars & { workspaceId: string }) => gate(() => fn(vars)),
    onSuccess: () => {
      // The workspace's detail and the list both sit under `workspaces.all`.
      for (const key of [keys.workspaces.all, keys.subscriptions.all, keys.overview.all, keys.audit.all])
        void client.invalidateQueries({ queryKey: key });
    },
  });
}

export const useActivateTrial = () =>
  useWorkspaceMutation<{ planKey: string; hours?: number }>(({ workspaceId, planKey, hours }) =>
    api("POST", apiPath`/v1/admin/workspaces/${workspaceId}/trial`, {
      planKey,
      ...(hours === undefined ? {} : { hours }),
    }),
  );

export const useExtendTrial = () =>
  useWorkspaceMutation<{ hours: number }>(({ workspaceId, hours }) =>
    api("POST", apiPath`/v1/admin/workspaces/${workspaceId}/trial/extend`, { hours }),
  );

export const useTerminateTrial = () =>
  useWorkspaceMutation<{ reason: string }>(({ workspaceId, reason }) =>
    api("POST", apiPath`/v1/admin/workspaces/${workspaceId}/trial/terminate`, { reason }),
  );

export const useGrantEntitlement = () =>
  useWorkspaceMutation<{ planKey: string; planVersion: number; reason: string; expiresAt?: string }>(
    ({ workspaceId, ...body }) => api("POST", apiPath`/v1/admin/workspaces/${workspaceId}/grants`, body),
  );

export const useRevokeEntitlement = () =>
  useWorkspaceMutation<{ grantId: string }>(({ workspaceId, grantId }) =>
    api("DELETE", apiPath`/v1/admin/workspaces/${workspaceId}/grants/${grantId}`),
  );

function useAdminMutation<TVars>(fn: (vars: TVars) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: (vars: TVars) => gate(() => fn(vars)),
    onSuccess: () => {
      for (const key of [keys.admins.all, keys.overview.all, keys.audit.all])
        void client.invalidateQueries({ queryKey: key });
    },
  });
}

export const useGrantAdmin = () =>
  useAdminMutation<{ userId: string; roleKey: string; note?: string }>((body) => api("POST", "/v1/admin/admins", body));

export const useRevokeAdmin = () =>
  useAdminMutation<{ userId: string }>(({ userId }) => api("DELETE", apiPath`/v1/admin/admins/${userId}`));

// Plans and pricing (ADR-098 §1) ------------------------------------------------------------------
//
// Parsed with the contracts' schemas on the way in, so dates are dates and a response that drifted
// from the contract fails here, loudly, rather than as a blank cell.

/** `enabled` lets a screen skip the catalogue for a role without `plans.read`, instead of a 403. */
export const usePlans = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: keys.plans.list(),
    queryFn: async () => AdminPlanList.parse(await api("GET", "/v1/admin/plans")).plans,
  });

export const usePlanHistory = (key: string) =>
  useQuery({
    queryKey: keys.plans.history(key),
    queryFn: async () => AdminPlanHistory.parse(await api("GET", apiPath`/v1/admin/plans/${key}`)).versions,
  });

function usePlanMutation<TVars>(fn: (vars: TVars) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: async (vars: TVars) => AdminPlan.parse(await gate(() => fn(vars))),
    onSuccess: () => {
      for (const key of [keys.plans.all, keys.audit.all]) void client.invalidateQueries({ queryKey: key });
    },
  });
}

export const useCreatePlan = () => usePlanMutation<CreatePlanRequest>((body) => api("POST", "/v1/admin/plans", body));

export const useStartPlanVersion = () =>
  usePlanMutation<{ key: string }>(({ key }) => api("POST", apiPath`/v1/admin/plans/${key}/draft`));

export const useSavePlanDraft = () =>
  usePlanMutation<{ id: string; revision: number; body: PlanDraftBody }>(({ id, revision, body }) =>
    api("PUT", apiPath`/v1/admin/plans/versions/${id}`, body, ifMatch(revision)),
  );

export const usePublishPlan = () =>
  usePlanMutation<{ id: string; revision: number }>(({ id, revision }) =>
    api("POST", apiPath`/v1/admin/plans/versions/${id}/publish`, undefined, ifMatch(revision)),
  );

export const useRetirePlan = () =>
  usePlanMutation<{ id: string; reason: string }>(({ id, reason }) =>
    api("POST", apiPath`/v1/admin/plans/versions/${id}/retire`, { reason }),
  );

/** Deleting answers 204, so it skips the parse the other plan mutations do. */
export function useDeletePlanDraft() {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: ({ id, revision }: { id: string; revision: number }) =>
      gate(() => api("DELETE", apiPath`/v1/admin/plans/versions/${id}`, undefined, ifMatch(revision))),
    onSuccess: () => {
      for (const key of [keys.plans.all, keys.audit.all]) void client.invalidateQueries({ queryKey: key });
    },
  });
}

// Subscriptions (ADR-098 §4) ----------------------------------------------------------------------

export const useSubscriptions = (query: Omit<SubscriptionListQuery, "limit">) =>
  useQuery({
    queryKey: keys.subscriptions.list(query),
    queryFn: async () =>
      SubscriptionList.parse(
        await api(
          "GET",
          `/v1/admin/subscriptions${qs({ search: query.search, state: query.state, plan: query.plan, after: query.after })}`,
        ),
      ),
  });

export const useCreateSubscription = () =>
  useWorkspaceMutation<CreateSubscriptionRequest>(({ workspaceId, ...body }) =>
    api("POST", apiPath`/v1/admin/workspaces/${workspaceId}/subscription`, body),
  );

export type SubscriptionAction = "plan" | "extend" | "suspend" | "resume" | "cancel";

/** One of the five changes to a subscription, each sent with the revision on screen. */
export const useSubscriptionAction = () =>
  useWorkspaceMutation<{
    action: SubscriptionAction;
    subscription: Subscription;
    body: { reason: string; planKey?: string; days?: number };
  }>(({ action, subscription, body }) =>
    api("POST", apiPath`/v1/admin/subscriptions/${subscription.id}/${action}`, body, ifMatch(subscription.revision)),
  );

// People (ADR-098 §5) -----------------------------------------------------------------------------

export const useUser = (userId: string) =>
  useQuery({
    queryKey: keys.users.detail(userId),
    queryFn: async () => AdminUserDetail.parse(await api("GET", apiPath`/v1/admin/users/${userId}`)),
  });

export type UserAction = "suspend" | "unsuspend" | "sign-out";

export function useUserAction() {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: ({ userId, action, reason }: { userId: string; action: UserAction; reason: string }) =>
      gate(() => api("POST", apiPath`/v1/admin/users/${userId}/${action}`, { reason })),
    onSuccess: () => {
      // The person's detail and the list both sit under `users.all`.
      for (const key of [keys.users.all, keys.audit.all]) void client.invalidateQueries({ queryKey: key });
    },
  });
}
