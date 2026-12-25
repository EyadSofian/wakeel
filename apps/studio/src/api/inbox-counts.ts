import { useQuery } from "@tanstack/react-query";
import type { InboxCounts } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/**
 * The inbox's numbers, apart from the rest of the inbox's calls: every page's column shows one of
 * them (ADR-135 §3), and the first load must not carry the whole inbox for it.
 */

/** Under the inbox's own key, so an inbox event refreshes it too. */
export const inboxCountsKey = (ws: string) => ["inbox", ws, "counts"] as const;

/** `everyMinute` is for pages outside the inbox, which have no event stream to say when to ask again. */
export function useInboxCounts(ws: string, { everyMinute = false } = {}) {
  return useQuery({
    queryKey: inboxCountsKey(ws),
    queryFn: () => api<InboxCounts>("GET", `/v1/workspaces/${ws}/inbox/counts`),
    ...(everyMinute ? { refetchInterval: 60_000 } : {}),
  });
}
