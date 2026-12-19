import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgentCard, CardManifest } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/** The workspace's own cards (ADR-116). A card carries a revision that goes back as `If-Match`. */
const base = (ws: string) => `/v1/workspaces/${ws}/cards`;
const key = (ws: string) => ["cards", ws] as const;

export const useCards = (ws: string) =>
  useQuery({
    queryKey: key(ws),
    queryFn: () => api<{ data: AgentCard[] }>("GET", base(ws)).then((p) => p.data),
  });

export function useSaveCard(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      card,
      manifest,
      publish,
    }: {
      card?: Pick<AgentCard, "id" | "revision">;
      manifest: CardManifest;
      publish: boolean;
    }) =>
      card
        ? api<AgentCard>("PUT", `${base(ws)}/${card.id}`, { manifest, publish }, { "if-match": `"${card.revision}"` })
        : api<AgentCard>("POST", base(ws), { manifest, publish }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(ws) }),
  });
}

export function useDeleteCard(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("DELETE", `${base(ws)}/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(ws) }),
  });
}
