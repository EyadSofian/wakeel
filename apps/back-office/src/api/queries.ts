import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminPermission } from "@wakeel/contracts";
import { api, rememberCsrf } from "./client";

/**
 * Every call the Back Office makes, typed, in one place.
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
  source: "grant" | "trial" | "plan" | "none";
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
    queryFn: () => api.get<WorkspaceState>(`/v1/admin/workspaces/${workspaceId}`),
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
  return useMutation({
    mutationFn: fn,
    onSuccess: (_data, vars) => {
      void client.invalidateQueries({ queryKey: ["workspace", (vars as { workspaceId: string }).workspaceId] });
      void client.invalidateQueries({ queryKey: ["workspaces"] });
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
  return useMutation({
    mutationFn: fn,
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
