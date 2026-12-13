import { useQuery } from "@tanstack/react-query";
import type { AdminPermission } from "@wakeel/contracts/browser";
import { api, setCsrfToken } from "@wakeel/web/api";

/*
 * Who is signed in, apart from every screen's queries (ADR-102 §2): the shell needs only this, and
 * importing it from `queries.ts` brought every screen's response schemas, and zod with them, onto
 * the first screen.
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
      const session = await api<{ csrfToken?: string; user?: { name: string; email: string } }>(
        "GET",
        "/v1/auth/session",
      );
      setCsrfToken(session.csrfToken);
      const me = await api<AdminMe>("GET", "/v1/admin/me");
      return { ...me, user: session.user ?? null } satisfies AdminViewer;
    },
    retry: false,
  });
}
