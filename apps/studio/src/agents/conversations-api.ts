import { useInfiniteQuery } from "@tanstack/react-query";
import { ConversationHistoryPage, ConversationTranscriptPage } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { agentKeys } from "./api";

/**
 * An agent's live conversation history (ADR-099 §5): the threads, newest activity first, and one
 * thread's transcript. Read-only; `conversation.read` on the server. Test-chat conversations are
 * not here (the history lists `live` ones only); they show under Runs.
 */

export type ConversationFilter = "all" | "problems" | "handed_off";

export interface ConversationQuery {
  filter: ConversationFilter;
  /** Matches the person's id or name, or text in any message. */
  search: string;
}

const base = (ws: string, botId: string) => `/v1/workspaces/${ws}/bots/${botId}/conversations`;

export const conversationKeys = {
  list: (ws: string, botId: string, q: ConversationQuery) =>
    [...agentKeys.draft(ws, botId), "conversations", q.filter, q.search] as const,
  transcript: (ws: string, botId: string, id: string) => [...agentKeys.draft(ws, botId), "conversation", id] as const,
};

/** The query string for a page of the list; the filter maps to the API's own flags. */
export function listParams(q: ConversationQuery, cursor: string | undefined): string {
  const params = new URLSearchParams({ limit: "30" });
  if (q.filter === "problems") params.set("hasError", "true");
  if (q.filter === "handed_off") params.set("handedOff", "true");
  const search = q.search.trim();
  if (search) params.set("search", search.slice(0, 250));
  if (cursor) params.set("cursor", cursor);
  return params.toString();
}

export function useConversations(ws: string, botId: string, q: ConversationQuery) {
  return useInfiniteQuery({
    queryKey: conversationKeys.list(ws, botId, q),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      ConversationHistoryPage.parse(await api("GET", `${base(ws, botId)}?${listParams(q, pageParam)}`)),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Live traffic keeps arriving; the first page refreshes, older pages stay as loaded.
    refetchInterval: 15_000,
  });
}

/** A transcript, newest 50 messages first loaded; `fetchNextPage` loads earlier ones. */
export function useTranscript(ws: string, botId: string, conversationId: string) {
  return useInfiniteQuery({
    queryKey: conversationKeys.transcript(ws, botId, conversationId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      ConversationTranscriptPage.parse(
        await api(
          "GET",
          `${base(ws, botId)}/${conversationId}?limit=50${pageParam === undefined ? "" : `&cursor=${pageParam}`}`,
        ),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
