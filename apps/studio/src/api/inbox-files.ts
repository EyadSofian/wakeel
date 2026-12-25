import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Channel,
  ChannelTemplate,
  ChannelTemplateList,
  SendReplyResponse,
  SendTemplateRequest,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { inboxKeys } from "./inbox";

/** Files and templates in the inbox (ADR-133). */
const base = (ws: string) => `/v1/workspaces/${ws}`;

const attachmentUrl = (ws: string, id: string) =>
  api<{ url: string }>("GET", `${base(ws)}/inbox/attachments/${id}/url`).then((r) => r.url);

/**
 * The address a picture or player reads from. Outside the inbox's own keys, so a new message does not
 * give every picture on screen a new address; it is asked for again when it stops working.
 */
export function useAttachmentUrl(ws: string, id: string, enabled: boolean) {
  return useQuery({
    enabled,
    queryKey: ["inbox-file", ws, id],
    queryFn: () => attachmentUrl(ws, id),
    // The link lives five minutes.
    staleTime: 4 * 60_000,
    gcTime: 4 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Saves the file: the link names it, so the browser downloads it instead of opening it. */
export function useDownloadAttachment(ws: string) {
  return useMutation({
    mutationFn: async (id: string) => {
      const a = document.createElement("a");
      a.href = await attachmentUrl(ws, id);
      a.rel = "noopener";
      a.click();
    },
  });
}

const templatesKey = (ws: string, channelId: string) => ["inbox-templates", ws, channelId] as const;

export function useTemplates(ws: string, channelId: string) {
  return useQuery({
    queryKey: templatesKey(ws, channelId),
    queryFn: () => api<ChannelTemplateList>("GET", `${base(ws)}/channels/${channelId}/templates`).then((r) => r.data),
  });
}

/** Saves the account id when it changed, then asks WhatsApp for the current list. */
export function useSyncTemplates(ws: string, channel: Channel) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (businessAccountId: string): Promise<ChannelTemplate[]> => {
      if (channel.settings["businessAccountId"] !== businessAccountId) {
        await api("PATCH", `${base(ws)}/channels/${channel.id}`, {
          settings: { ...channel.settings, businessAccountId },
        });
        await qc.invalidateQueries({ queryKey: inboxKeys.channels(ws) });
      }
      const list = await api<ChannelTemplateList>("POST", `${base(ws)}/channels/${channel.id}/templates/sync`);
      return list.data;
    },
    onSuccess: (list) => qc.setQueryData(templatesKey(ws, channel.id), list),
  });
}

export function useSendTemplate(ws: string, threadId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SendTemplateRequest) =>
      api<SendReplyResponse>("POST", `${base(ws)}/inbox/threads/${threadId}/template`, body),
    onSettled: () => qc.invalidateQueries({ queryKey: inboxKeys.all(ws) }),
  });
}
