import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AdminPermission,
  AdminPlan,
  AdminPlanHistory,
  AdminPlanList,
  AdminUserDetail,
  type CreatePlanRequest,
  type CreateSubscriptionRequest,
  type PlanDraftBody,
  Subscription,
  SubscriptionList,
  type SubscriptionListQuery,
} from "@wakeel/contracts";
import { useStepUpGate } from "../shell/StepUp";
import { api, rememberCsrf } from "./client";

/**
 * Every call the Back Office makes, typed, in one place. Every mutation goes through the step-up
 * gate (ADR-103 §5), so a destructive action refused for a missing code asks for one and repeats.
 *
 * The shapes mirror what `/v1/admin/*` returns. They are hand-written rather than inferred because
 * the api's responses are built from repository rows and this is the contract the screens read; a
 * mismatch should be a type error here, not a blank cell.
 */

export interface AdminMe {
  userId: string;
  roleKey: string | null;
  roleName: string | null;
  permissions: AdminPermission[];
  allPermissions: readonly AdminPermission[];
}

/** The administrator, with the name and address from their session for the greeting and the column. */
export type AdminViewer = AdminMe & { user: { name: string; email: string } | null };

export interface Overview {
  users: number;
  verifiedUsers: number;
  workspaces: number;
  activeTrials: number;
  admins: number;
}

export interface PlatformUser {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: string;
  workspaceCount: number;
  /** ADR-098 §5. */
  suspended: boolean;
  lastSignInAt: string | null;
}

export interface PlatformWorkspace {
  id: string;
  name: string;
  slug: string;
  plan: string;
  createdAt: string;
  memberCount: number;
  trialStatus: string | null;
  trialEndsAt: string | null;
}

export interface Trial {
  id: string;
  workspaceId: string;
  planKey: string;
  status: "active" | "expired" | "terminated" | "converted";
  startedAt: string;
  endsAt: string;
  originalEndsAt: string;
  extendedSeconds: number;
  extensionCount: number;
}

export interface Entitlement {
  planKey: string;
  source: "grant" | "subscription" | "trial" | "plan" | "none";
  trialEndsAt: string | null;
}

export interface Grant {
  id: string;
  workspaceId: string;
  planKey: string;
  planVersion: number;
  reason: string;
  grantedBy: string | null;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface WorkspaceState {
  entitlement: Entitlement;
  trial: Trial | null;
  grants: Grant[];
  /** ADR-098 §4: the live subscription, parsed with its contract schema. */
  subscription: Subscription | null;
}

export interface AdminGrantRow {
  id: string;
  userId: string;
  email: string;
  name: string;
  roleKey: string;
  roleName: string;
  twoFactorEnabled: boolean;
  grantedAt: string;
  revokedAt: string | null;
  note: string;
}

export interface AdminRole {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: AdminPermission[];
  isBuiltin: boolean;
}

export interface AuditEntry {
  id: string;
  actorUserId: string;
  permission: string;
  action: string;
  targetType: string;
  targetId: string | null;
  targetWorkspaceId: string | null;
  requestId: string | null;
  createdAt: string;
}

export interface Page<T> {
  hasMore: boolean;
  items: T[];
}

const qs = (params: Record<string, string | number | boolean | undefined>): string => {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") search.set(k, String(v));
  }
  const s = search.toString();
  return s === "" ? "" : `?${s}`;
};

/**
 * The signed-in administrator, and what their role allows.
 *
 * `retry: false` because the interesting answers here are 401 and 403, and retrying either only
 * delays the screen that explains it. The session's CSRF token is captured on the way past so
 * mutations can send it.
 */
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const session = await api.get<{ csrfToken?: string; user?: { name: string; email: string } }>("/v1/auth/session");
      rememberCsrf(session.csrfToken);
      const me = await api.get<AdminMe>("/v1/admin/me");
      return { ...me, user: session.user ?? null } satisfies AdminViewer;
    },
    retry: false,
  });
}

/** Per-day sign-ups and workspaces, and workspaces per plan (ADR-092 operator dashboard). */
export interface OverviewActivity {
  days: string[];
  signups: number[];
  workspaces: number[];
  plans: { planKey: string; workspaces: number }[];
}

export const useOverviewActivity = () =>
  useQuery({
    queryKey: ["overview", "activity"],
    queryFn: () => api.get<OverviewActivity>("/v1/admin/overview/activity"),
  });

export const useOverview = () =>
  useQuery({ queryKey: ["overview"], queryFn: () => api.get<Overview>("/v1/admin/overview") });

export const useUsers = (search: string, after?: string) =>
  useQuery({
    queryKey: ["users", search, after ?? ""],
    queryFn: () => api.get<{ users: PlatformUser[]; hasMore: boolean }>(`/v1/admin/users${qs({ search, after })}`),
  });

export const useWorkspaces = (search: string, after?: string) =>
  useQuery({
    queryKey: ["workspaces", search, after ?? ""],
    queryFn: () =>
      api.get<{ workspaces: PlatformWorkspace[]; hasMore: boolean }>(`/v1/admin/workspaces${qs({ search, after })}`),
  });

export const useWorkspace = (workspaceId: string) =>
  useQuery({
    queryKey: ["workspace", workspaceId],
    queryFn: async () => {
      const raw = await api.get<Omit<WorkspaceState, "subscription"> & { subscription: unknown }>(
        `/v1/admin/workspaces/${workspaceId}`,
      );
      return { ...raw, subscription: raw.subscription === null ? null : Subscription.parse(raw.subscription) };
    },
  });

export const useAdmins = (includeRevoked: boolean) =>
  useQuery({
    queryKey: ["admins", includeRevoked],
    queryFn: () =>
      api.get<{ admins: AdminGrantRow[]; roles: AdminRole[] }>(`/v1/admin/admins${qs({ includeRevoked })}`),
  });

export const useAudit = (actorUserId?: string, targetWorkspaceId?: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ["audit", actorUserId ?? "", targetWorkspaceId ?? ""],
    queryFn: () =>
      api.get<{ entries: AuditEntry[]; hasMore: boolean }>(`/v1/admin/audit${qs({ actorUserId, targetWorkspaceId })}`),
  });

/** Invalidates everything a workspace mutation can change, including the overview's counts. */
function useWorkspaceMutation<TVars>(fn: (vars: TVars & { workspaceId: string }) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: (vars: TVars & { workspaceId: string }) => gate(() => fn(vars)),
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: ["workspace", (vars as { workspaceId: string }).workspaceId] });
      void client.invalidateQueries({ queryKey: ["workspaces"] });
      void client.invalidateQueries({ queryKey: ["subscriptions"] });
      void client.invalidateQueries({ queryKey: ["overview"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export const useActivateTrial = () =>
  useWorkspaceMutation<{ planKey: string; hours?: number }>(({ workspaceId, planKey, hours }) =>
    api.post(`/v1/admin/workspaces/${workspaceId}/trial`, { planKey, ...(hours === undefined ? {} : { hours }) }),
  );

export const useExtendTrial = () =>
  useWorkspaceMutation<{ hours: number }>(({ workspaceId, hours }) =>
    api.post(`/v1/admin/workspaces/${workspaceId}/trial/extend`, { hours }),
  );

export const useTerminateTrial = () =>
  useWorkspaceMutation<{ reason: string }>(({ workspaceId, reason }) =>
    api.post(`/v1/admin/workspaces/${workspaceId}/trial/terminate`, { reason }),
  );

export const useGrantEntitlement = () =>
  useWorkspaceMutation<{ planKey: string; planVersion: number; reason: string; expiresAt?: string }>(
    ({ workspaceId, ...body }) => api.post(`/v1/admin/workspaces/${workspaceId}/grants`, body),
  );

export const useRevokeEntitlement = () =>
  useWorkspaceMutation<{ grantId: string }>(({ workspaceId, grantId }) =>
    api.del(`/v1/admin/workspaces/${workspaceId}/grants/${grantId}`),
  );

function useAdminMutation<TVars>(fn: (vars: TVars) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: (vars: TVars) => gate(() => fn(vars)),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["admins"] });
      void client.invalidateQueries({ queryKey: ["overview"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export const useGrantAdmin = () =>
  useAdminMutation<{ userId: string; roleKey: string; note?: string }>((body) => api.post("/v1/admin/admins", body));

export const useRevokeAdmin = () =>
  useAdminMutation<{ userId: string }>(({ userId }) => api.del(`/v1/admin/admins/${userId}`));

// Plans and pricing (ADR-098 §1) ------------------------------------------------------------------
//
// Parsed with the contracts' schemas on the way in, so dates are dates and a response that drifted
// from the contract fails here, loudly, rather than as a blank cell.

/** `enabled` lets a screen skip the catalogue for a role without `plans.read`, instead of a 403. */
export const usePlans = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: ["plans"],
    queryFn: async () => AdminPlanList.parse(await api.get("/v1/admin/plans")).plans,
  });

export const usePlanHistory = (key: string) =>
  useQuery({
    queryKey: ["plans", key],
    queryFn: async () => AdminPlanHistory.parse(await api.get(`/v1/admin/plans/${key}`)).versions,
  });

function usePlanMutation<TVars>(fn: (vars: TVars) => Promise<unknown>) {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: async (vars: TVars) => AdminPlan.parse(await gate(() => fn(vars))),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["plans"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

export const useCreatePlan = () => usePlanMutation<CreatePlanRequest>((body) => api.post("/v1/admin/plans", body));

export const useStartPlanVersion = () =>
  usePlanMutation<{ key: string }>(({ key }) => api.post(`/v1/admin/plans/${key}/draft`));

export const useSavePlanDraft = () =>
  usePlanMutation<{ id: string; revision: number; body: PlanDraftBody }>(({ id, revision, body }) =>
    api.put(`/v1/admin/plans/versions/${id}`, body, { ifMatch: revision }),
  );

export const usePublishPlan = () =>
  usePlanMutation<{ id: string; revision: number }>(({ id, revision }) =>
    api.post(`/v1/admin/plans/versions/${id}/publish`, undefined, { ifMatch: revision }),
  );

export const useRetirePlan = () =>
  usePlanMutation<{ id: string; reason: string }>(({ id, reason }) =>
    api.post(`/v1/admin/plans/versions/${id}/retire`, { reason }),
  );

/** Deleting answers 204, so it skips the parse the other plan mutations do. */
export function useDeletePlanDraft() {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: ({ id, revision }: { id: string; revision: number }) =>
      gate(() => api.del(`/v1/admin/plans/versions/${id}`, { ifMatch: revision })),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["plans"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}

// Subscriptions (ADR-098 §4) ----------------------------------------------------------------------

export const useSubscriptions = (query: Omit<SubscriptionListQuery, "limit">) =>
  useQuery({
    queryKey: ["subscriptions", query],
    queryFn: async () =>
      SubscriptionList.parse(
        await api.get(
          `/v1/admin/subscriptions${qs({ search: query.search, state: query.state, plan: query.plan, after: query.after })}`,
        ),
      ),
  });

export const useCreateSubscription = () =>
  useWorkspaceMutation<CreateSubscriptionRequest>(({ workspaceId, ...body }) =>
    api.post(`/v1/admin/workspaces/${workspaceId}/subscription`, body),
  );

export type SubscriptionAction = "plan" | "extend" | "suspend" | "resume" | "cancel";

/** One of the five changes to a subscription, each sent with the revision on screen. */
export const useSubscriptionAction = () =>
  useWorkspaceMutation<{
    action: SubscriptionAction;
    subscription: Subscription;
    body: { reason: string; planKey?: string; days?: number };
  }>(({ action, subscription, body }) =>
    api.post(`/v1/admin/subscriptions/${subscription.id}/${action}`, body, { ifMatch: subscription.revision }),
  );

// People (ADR-098 §5) -----------------------------------------------------------------------------

export const useUser = (userId: string) =>
  useQuery({
    queryKey: ["user", userId],
    queryFn: async () => AdminUserDetail.parse(await api.get(`/v1/admin/users/${userId}`)),
  });

export type UserAction = "suspend" | "unsuspend" | "sign-out";

export function useUserAction() {
  const client = useQueryClient();
  const gate = useStepUpGate();
  return useMutation({
    mutationFn: ({ userId, action, reason }: { userId: string; action: UserAction; reason: string }) =>
      gate(() => api.post(`/v1/admin/users/${userId}/${action}`, { reason })),
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: ["user", vars.userId] });
      void client.invalidateQueries({ queryKey: ["users"] });
      void client.invalidateQueries({ queryKey: ["audit"] });
    },
  });
}
