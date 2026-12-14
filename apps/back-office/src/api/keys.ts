import type { SubscriptionListQuery } from "@wakeel/contracts/browser";

/**
 * Every React Query key the Back Office uses, in one place.
 *
 * Keys are hierarchical: each module has an `all` root, and its lists and details sit under it, so
 * invalidating `keys.users.all` after a change refreshes the list and every open detail without a
 * second call, and a typo cannot create a key nothing ever invalidates.
 */
const root = {
  overview: ["overview"],
  users: ["users"],
  workspaces: ["workspaces"],
  admins: ["admins"],
  audit: ["audit"],
  plans: ["plans"],
  subscriptions: ["subscriptions"],
} as const;

export const keys = {
  me: ["me"] as const,
  overview: {
    all: root.overview,
    summary: () => [...root.overview, "summary"] as const,
    activity: () => [...root.overview, "activity"] as const,
  },
  users: {
    all: root.users,
    list: (search: string, after: string | undefined) => [...root.users, "list", search, after ?? ""] as const,
    detail: (userId: string) => [...root.users, "detail", userId] as const,
  },
  workspaces: {
    all: root.workspaces,
    list: (search: string, after: string | undefined) => [...root.workspaces, "list", search, after ?? ""] as const,
    detail: (workspaceId: string) => [...root.workspaces, "detail", workspaceId] as const,
    /** Under the workspace root, so any change to the workspace reads its payments again. */
    orders: (workspaceId: string) => [...root.workspaces, "orders", workspaceId] as const,
  },
  admins: {
    all: root.admins,
    list: (includeRevoked: boolean) => [...root.admins, "list", includeRevoked] as const,
  },
  audit: {
    all: root.audit,
    list: (filters: Record<string, string | undefined>) => [...root.audit, "list", filters] as const,
    facets: () => [...root.audit, "facets"] as const,
  },
  plans: {
    all: root.plans,
    list: () => [...root.plans, "list"] as const,
    history: (key: string) => [...root.plans, "history", key] as const,
  },
  subscriptions: {
    all: root.subscriptions,
    list: (query: Omit<SubscriptionListQuery, "limit">) => [...root.subscriptions, "list", query] as const,
  },
};
