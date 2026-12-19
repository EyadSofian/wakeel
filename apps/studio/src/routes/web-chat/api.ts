import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AvatarUpload,
  AvatarUploaded,
  IdentitySecretCreated,
  PopupDraftRequest,
  PopupDraftResponse,
  WebChatWidget,
  WebChatWidgetView,
} from "@wakeel/contracts/browser";
import { api, ifMatch } from "@wakeel/web/api";
import { inboxKeys } from "../../api/inbox";

/** The web chat widget's calls (ADR-124 §2). Saves send the ETag they were read with. */
const widgetUrl = (ws: string, channelId: string) => `/v1/workspaces/${ws}/channels/${channelId}/widget`;

export const widgetKey = (ws: string, channelId: string) => ["web-chat", ws, channelId] as const;

export function useWidget(ws: string, channelId: string | undefined) {
  return useQuery({
    queryKey: widgetKey(ws, channelId ?? ""),
    queryFn: () => api<WebChatWidgetView>("GET", widgetUrl(ws, channelId ?? "")),
    enabled: Boolean(channelId),
    // The screen holds the builder's draft; a background refetch must not replace it under them.
    refetchOnWindowFocus: false,
  });
}

export function useSaveWidget(ws: string, channelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ etag, widget }: { etag: string; widget: WebChatWidget }) =>
      api<WebChatWidgetView>("PUT", widgetUrl(ws, channelId), widget, ifMatch(etag)),
    onSuccess: (view) => {
      qc.setQueryData(widgetKey(ws, channelId), view);
      void qc.invalidateQueries({ queryKey: inboxKeys.channels(ws) });
    },
  });
}

export function useIdentitySecret(ws: string, channelId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<IdentitySecretCreated>("POST", `${widgetUrl(ws, channelId)}/identity-secret`),
    onSuccess: () => {
      qc.setQueryData<WebChatWidgetView>(widgetKey(ws, channelId), (v) => (v ? { ...v, hasIdentitySecret: true } : v));
    },
  });
}

export function useDraftPopups(ws: string, channelId: string) {
  return useMutation({
    mutationFn: (body: PopupDraftRequest) =>
      api<PopupDraftResponse>("POST", `${widgetUrl(ws, channelId)}/popups/draft`, body),
  });
}

/** ADR-125: sends the picture, already cut to a small square; the answer is its address. */
export function useUploadAvatar(ws: string, channelId: string) {
  return useMutation({
    mutationFn: (upload: AvatarUpload) => api<AvatarUploaded>("POST", `${widgetUrl(ws, channelId)}/avatar`, upload),
  });
}
