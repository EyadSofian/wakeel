import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Channel,
  ChannelCreated,
  ChannelHealthCheck,
  ChannelSetup,
  Contact,
  CreateChannelRequest,
  CreateContactRequest,
  InboxCounts,
  InboxView,
  ResolveRequest,
  SendReplyRequest,
  SendReplyResponse,
  SnoozeRequest,
  ThreadDetail,
  ThreadPage,
  UpdateChannelRequest,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { useEffect } from "react";
import { useMembers, useSession } from "./queries";

/** The inbox screens' calls (ADR-112 to 114). Realtime events carry ids only; these refetch. */
const base = (ws: string) => `/v1/workspaces/${ws}`;

export const inboxKeys = {
  all: (ws: string) => ["inbox", ws] as const,
  threads: (ws: string, view: InboxView, search: string, channelId: string | undefined) =>
    ["inbox", ws, "threads", view, search, channelId ?? ""] as const,
  thread: (ws: string, id: string) => ["inbox", ws, "thread", id] as const,
  counts: (ws: string) => ["inbox", ws, "counts"] as const,
  channels: (ws: string) => ["inbox", ws, "channels"] as const,
  contacts: (ws: string, search: string) => ["inbox", ws, "contacts", search] as const,
};

export function useInboxCounts(ws: string) {
  return useQuery({
    queryKey: inboxKeys.counts(ws),
    queryFn: () => api<InboxCounts>("GET", `${base(ws)}/inbox/counts`),
  });
}

export type ThreadSort = "newest" | "waiting_longest";

export function useThreads(
  ws: string,
  view: InboxView,
  search: string,
  channelId?: string,
  sort: ThreadSort = "newest",
) {
  return useInfiniteQuery({
    queryKey: [...inboxKeys.threads(ws, view, search, channelId), sort],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ view, limit: "30", sort });
      if (search) q.set("search", search);
      if (channelId) q.set("channelId", channelId);
      if (pageParam) q.set("cursor", pageParam);
      return api<ThreadPage>("GET", `${base(ws)}/inbox/threads?${q}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useThread(ws: string, threadId: string | undefined) {
  return useQuery({
    enabled: threadId !== undefined,
    queryKey: inboxKeys.thread(ws, threadId ?? ""),
    queryFn: () => api<ThreadDetail>("GET", `${base(ws)}/inbox/threads/${threadId}?limit=100`),
  });
}

/** One EventSource per open inbox: any event refreshes what is on screen. EventSource reconnects by itself. */
export function useInboxEvents(ws: string) {
  const qc = useQueryClient();
  useEffect(() => {
    const source = new EventSource(`${base(ws)}/inbox/events`, { withCredentials: true });
    const refresh = () => void qc.invalidateQueries({ queryKey: inboxKeys.all(ws) });
    source.addEventListener("inbox", refresh);
    return () => source.close();
  }, [ws, qc]);
}

function useAct<T>(ws: string, threadId: string, run: (body: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSettled: () => qc.invalidateQueries({ queryKey: inboxKeys.all(ws) }),
    meta: { threadId },
  });
}

export const useSendReply = (ws: string, threadId: string) =>
  useAct<SendReplyRequest>(ws, threadId, (body) =>
    api<SendReplyResponse>("POST", `${base(ws)}/inbox/threads/${threadId}/messages`, body),
  );
export const useAddNote = (ws: string, threadId: string) =>
  useAct<{ body: string; mentions: string[] }>(ws, threadId, (body) =>
    api("POST", `${base(ws)}/inbox/threads/${threadId}/notes`, body),
  );
export const useClaim = (ws: string, threadId: string) =>
  useAct<void>(ws, threadId, () => api("POST", `${base(ws)}/inbox/threads/${threadId}/claim`));
export const usePending = (ws: string, threadId: string) =>
  useAct<void>(ws, threadId, () => api("POST", `${base(ws)}/inbox/threads/${threadId}/pending`));
export const useSnooze = (ws: string, threadId: string) =>
  useAct<SnoozeRequest>(ws, threadId, (body) => api("POST", `${base(ws)}/inbox/threads/${threadId}/snooze`, body));
export const useResolve = (ws: string, threadId: string) =>
  useAct<ResolveRequest>(ws, threadId, (body) => api("POST", `${base(ws)}/inbox/threads/${threadId}/resolve`, body));
export const useResumeAi = (ws: string, threadId: string) =>
  useAct<void>(ws, threadId, () => api("POST", `${base(ws)}/inbox/threads/${threadId}/resume-ai`));
export const useAssign = (ws: string, threadId: string) =>
  useAct<{ membershipId: string | null }>(ws, threadId, (body) =>
    api("POST", `${base(ws)}/inbox/threads/${threadId}/assign`, body),
  );
export const useMarkRead = (ws: string, threadId: string) =>
  useAct<{ seq: number }>(ws, threadId, (body) => api("POST", `${base(ws)}/inbox/threads/${threadId}/read`, body));
export const useRetrySend = (ws: string, threadId: string) =>
  useAct<{ outboundId: string; confirmUnknown: boolean }>(ws, threadId, ({ outboundId, confirmUnknown }) =>
    api("POST", `${base(ws)}/inbox/outbound/${outboundId}/retry`, { confirmUnknown }),
  );

export function useChannels(ws: string) {
  return useQuery({
    queryKey: inboxKeys.channels(ws),
    queryFn: () => api<{ data: Channel[] }>("GET", `${base(ws)}/channels`).then((p) => p.data),
  });
}

function useChannelWrite<T, R>(ws: string, run: (body: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSuccess: () => qc.invalidateQueries({ queryKey: inboxKeys.channels(ws) }) });
}

export const useCreateChannel = (ws: string) =>
  useChannelWrite<CreateChannelRequest, ChannelCreated>(ws, (body) => api("POST", `${base(ws)}/channels`, body));
export const useUpdateChannel = (ws: string) =>
  useChannelWrite<{ id: string; patch: UpdateChannelRequest }, Channel>(ws, ({ id, patch }) =>
    api("PATCH", `${base(ws)}/channels/${id}`, patch),
  );
export const useDeleteChannel = (ws: string) =>
  useChannelWrite<string, void>(ws, (id) => api("DELETE", `${base(ws)}/channels/${id}`));
export const useCheckChannel = (ws: string) =>
  useChannelWrite<string, ChannelHealthCheck>(ws, (id) => api("POST", `${base(ws)}/channels/${id}/check`));
export const useChannelSetup = (ws: string) =>
  useMutation({ mutationFn: (id: string) => api<ChannelSetup>("POST", `${base(ws)}/channels/${id}/setup`) });
export const useSimulate = (ws: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { channelId: string; customer: string; name?: string; text: string }) =>
      api<{ threadId: string | null }>("POST", `${base(ws)}/inbox/simulator/messages`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: inboxKeys.all(ws) }),
  });
};

export function useContacts(ws: string, search: string) {
  return useQuery({
    queryKey: inboxKeys.contacts(ws, search),
    queryFn: () =>
      api<{ data: Contact[] }>(
        "GET",
        `${base(ws)}/contacts?limit=100${search ? `&search=${encodeURIComponent(search)}` : ""}`,
      ).then((p) => p.data),
  });
}

export function useCreateContact(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateContactRequest) => api<Contact>("POST", `${base(ws)}/contacts`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inbox", ws, "contacts"] }),
  });
}

export function useLinkContact(ws: string, threadId: string) {
  return useAct<{ contactId: string }>(ws, threadId, (body) =>
    api("POST", `${base(ws)}/inbox/threads/${threadId}/link-contact`, body),
  );
}

/** The signed-in member's id in this workspace, and the team (to name an owner). */
export function useMe(ws: string) {
  const session = useSession();
  const members = useMembers(ws);
  const userId = session.data?.user.id;
  return {
    membershipId: members.data?.find((m) => m.userId === userId)?.id,
    members: members.data ?? [],
  };
}
