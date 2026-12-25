import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  ApiKeyResponse,
  BotResponse,
  InvitationResponse,
  MemberAccess,
  MemberResponse,
  SessionResponse,
  WorkspaceResponse,
  WorkspaceRole,
  WorkspaceSummary,
} from "@wakeel/contracts/browser";
import { AgencySummary, PublicPlansResponse, QuotaStatus } from "@wakeel/contracts/browser";
import { ApiError, api, setCsrfToken } from "@wakeel/web/api";
import { z } from "zod";
import { sessionChanged } from "./session-change";

/** Query keys and hooks for the Phase 1 Studio API (tasks 1.2–1.6). */
interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export const keys = {
  session: ["session"] as const,
  workspaces: ["workspaces"] as const,
  workspace: (id: string) => ["workspace", id] as const,
  members: (id: string) => ["workspace", id, "members"] as const,
  invitations: (id: string) => ["workspace", id, "invitations"] as const,
  apiKeys: (id: string) => ["workspace", id, "api-keys"] as const,
  quota: (id: string) => ["quota", id] as const,
  agencies: ["agencies"] as const,
};

/** The signed-in session, or `null` when signed out. */
export function useSession() {
  return useQuery({
    queryKey: keys.session,
    queryFn: async () => {
      try {
        const s = await api<SessionResponse>("GET", "/v1/auth/session");
        setCsrfToken(s.csrfToken);
        return s;
      } catch (e) {
        if (e instanceof ApiError && e.code === "unauthenticated") {
          setCsrfToken(undefined);
          return null;
        }
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

const acceptSession = (qc: QueryClient, s: SessionResponse) => {
  sessionChanged();
  setCsrfToken(s.csrfToken);
  qc.setQueryData(keys.session, s);
  void qc.invalidateQueries({ queryKey: keys.workspaces });
};

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; password: string; rememberMe: boolean }) =>
      api<SessionResponse | { twoFactorRequired: true }>("POST", "/v1/auth/sign-in", body),
    // With two-factor on there is no session yet, only a challenge; nothing to accept.
    onSuccess: (s) => {
      if (!("twoFactorRequired" in s)) acceptSession(qc, s);
    },
  });
}

export function useSignUp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; email: string; password: string }) =>
      api<SessionResponse>("POST", "/v1/auth/sign-up", body),
    onSuccess: (s) => acceptSession(qc, s),
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("POST", "/v1/auth/sign-out"),
    onSuccess: () => {
      setCsrfToken(undefined);
      sessionChanged();
      qc.clear();
      qc.setQueryData(keys.session, null);
    },
  });
}

/** Asks for a reset link. Resolves the same way whether or not the address has an account. */
export function useForgotPassword() {
  return useMutation({
    mutationFn: (body: { email: string }) => api<void>("POST", "/v1/auth/password/forgot", body),
  });
}

/** Finishes a reset with the token from the emailed link. */
export function useResetPassword() {
  return useMutation({
    mutationFn: (body: { token: string; password: string }) => api<void>("POST", "/v1/auth/password/reset", body),
  });
}

/** Sends or resends the verification link for the signed-in account. */
export function useSendVerification() {
  return useMutation({ mutationFn: () => api<void>("POST", "/v1/auth/email/send-verification") });
}

/** Confirms an address from the emailed link. */
export function useVerifyEmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { token: string }) => api<void>("POST", "/v1/auth/email/verify", body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.session }),
  });
}

/** Which OAuth providers this deployment has credentials for. Drives whether a button exists. */
export function useProviders() {
  return useQuery({
    queryKey: ["auth", "providers"],
    queryFn: async () => (await api<{ providers: string[] }>("GET", "/v1/auth/providers")).providers,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Asks the api where to send the browser, then follows it. */
export function useStartSocialSignIn() {
  return useMutation({
    mutationFn: (provider: string) => api<{ url: string }>("POST", `/v1/auth/social/${provider}`),
    onSuccess: ({ url }) => {
      window.location.assign(url);
    },
  });
}

/**
 * Whether the signed-in person administers the platform, so the account menu can offer the Back
 * Office. Asked of `/v1/admin/me`, which answers 403 to everyone else. An administrator who still
 * has to turn on two-step verification is an administrator too: the Back Office tells them what to
 * do. This only decides a link; every Back Office request is checked again on the server.
 */
export function useAdminAccess() {
  return useQuery({
    queryKey: ["session", "admin"] as const,
    queryFn: async () => {
      try {
        await api<unknown>("GET", "/v1/admin/me");
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.code === "admin_mfa_required") return true;
        return false;
      }
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
}

/** Whether two-factor is on for the signed-in account (the Back Office requires it of admins). */
export function useTwoFactorStatus() {
  return useQuery({
    queryKey: ["session", "mfa"] as const,
    queryFn: () => api<{ enabled: boolean }>("GET", "/v1/auth/mfa"),
  });
}

/**
 * Starts enrolment. No password for an account that has none (Google only): the server then
 * requires a sign-in from the last ten minutes instead.
 */
export function useStartTwoFactor() {
  return useMutation({
    mutationFn: (body: { password?: string }) =>
      api<{ totpUri: string; backupCodes: string[] }>("POST", "/v1/auth/mfa/enrol", body),
  });
}

/** Finishes enrolment with a real code; the session rotates, so the session is read again. */
export function useConfirmTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string }) => api<void>("POST", "/v1/auth/mfa/confirm", body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.session }),
  });
}

/** Answers the two-factor challenge with a code from the authenticator. */
export function useVerifyTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string }) => api<void>("POST", "/v1/auth/mfa/verify", body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.session }),
  });
}

/** Answers it with a recovery code, which is spent in the process. */
export function useRecoverTwoFactor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { code: string }) => api<void>("POST", "/v1/auth/mfa/recover", body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.session }),
  });
}

export function useWorkspaces(enabled = true) {
  return useQuery({
    queryKey: keys.workspaces,
    queryFn: () => api<Page<WorkspaceSummary>>("GET", "/v1/workspaces").then((p) => p.data),
    enabled,
  });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) => api<WorkspaceResponse>("POST", "/v1/workspaces", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.workspaces }),
  });
}

export function useWorkspace(id: string) {
  return useQuery({
    // The column asks before a workspace is chosen (New workspace), with no id yet.
    enabled: id !== "",
    queryKey: keys.workspace(id),
    queryFn: () => api<WorkspaceResponse>("GET", `/v1/workspaces/${id}`),
  });
}

/** Where the workspace stands against its plan (ADR-085): the home's usage card and the agency page. */
/** The plans on sale (ADR-098 §3): public and cacheable, so they change rarely within a session. */
export function usePublicPlans() {
  return useQuery({
    queryKey: ["plans", "public"],
    queryFn: async () => PublicPlansResponse.parse(await api("GET", "/v1/plans")).plans,
    staleTime: 5 * 60_000,
  });
}

export function useQuota(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.quota(id),
    queryFn: async () => QuotaStatus.parse(await api("GET", `/v1/workspaces/${id}/quota`)),
    enabled,
  });
}

export function useUpdateWorkspace(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; slug?: string }) =>
      api<WorkspaceResponse>("PATCH", `/v1/workspaces/${id}`, body),
    onSuccess: (w) => {
      qc.setQueryData(keys.workspace(id), w);
      void qc.invalidateQueries({ queryKey: keys.workspaces });
    },
  });
}

export function useMembers(id: string) {
  return useQuery({
    queryKey: keys.members(id),
    queryFn: () => api<Page<MemberResponse>>("GET", `/v1/workspaces/${id}/members`).then((p) => p.data),
  });
}

/** Changes a member's role or which sides they may open (ADR-136). */
export function useUpdateMember(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, ...change }: { memberId: string; role?: WorkspaceRole; access?: MemberAccess }) =>
      api<MemberResponse>("PATCH", `/v1/workspaces/${id}/members/${memberId}`, change),
    onSettled: () => qc.invalidateQueries({ queryKey: keys.members(id) }),
  });
}

export function useRemoveMember(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) => api<void>("DELETE", `/v1/workspaces/${id}/members/${memberId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.members(id) }),
  });
}

export function useInvitations(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.invitations(id),
    queryFn: () => api<Page<InvitationResponse>>("GET", `/v1/workspaces/${id}/invitations`).then((p) => p.data),
    enabled,
  });
}

export function useInvite(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { email: string; role: WorkspaceRole; access: MemberAccess }) =>
      api<InvitationResponse & { acceptUrl: string }>("POST", `/v1/workspaces/${id}/invitations`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invitations(id) }),
  });
}

export function useRevokeInvitation(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) => api<void>("DELETE", `/v1/workspaces/${id}/invitations/${invitationId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.invitations(id) }),
  });
}

export function useAcceptInvitation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api<WorkspaceSummary>("POST", "/v1/invitations/accept", { token }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.workspaces }),
  });
}

export function useApiKeys(id: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.apiKeys(id),
    queryFn: () => api<Page<ApiKeyResponse>>("GET", `/v1/workspaces/${id}/api-keys`).then((p) => p.data),
    enabled,
  });
}

export function useCreateApiKey(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; scopes: string[] }) =>
      api<ApiKeyResponse & { key: string }>("POST", `/v1/workspaces/${id}/api-keys`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.apiKeys(id) }),
  });
}

export function useRevokeApiKey(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (keyId: string) => api<void>("DELETE", `/v1/workspaces/${id}/api-keys/${keyId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.apiKeys(id) }),
  });
}

// Bots (task 2.1 API).
export const botKeys = { list: (ws: string) => ["workspace", ws, "bots"] as const };

export function useBots(workspaceId: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    enabled,
    queryKey: botKeys.list(workspaceId),
    queryFn: () => api<Page<BotResponse>>("GET", `/v1/workspaces/${workspaceId}/bots`).then((p) => p.data),
  });
}

export function useCreateBot(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; slug: string }) =>
      api<BotResponse>("POST", `/v1/workspaces/${workspaceId}/bots`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: botKeys.list(workspaceId) }),
  });
}

/**
 * The agencies the person belongs to (ADR-085 phase 4). Here rather than beside the agency screen
 * because the sidebar asks for it on every page, and importing it from the screen pulled the whole
 * screen into the first load (ADR-102 §2).
 */
export function useAgencies() {
  return useQuery({
    queryKey: keys.agencies,
    queryFn: async () => z.object({ data: z.array(AgencySummary) }).parse(await api("GET", "/v1/agencies")).data,
  });
}
