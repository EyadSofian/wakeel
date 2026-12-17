import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  CreateIntegrationRequest,
  IntegrationConnection,
  IntegrationList,
  UpdateIntegrationRequest,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/** Integration connections (ADR-120 §1). Responses never carry a credential. */
const base = (ws: string) => `/v1/workspaces/${ws}/integrations`;
export const integrationKeys = { all: (ws: string) => ["integrations", ws] as const };
const ifMatch = (revision: number) => ({ "if-match": `"${revision}"` });

export const useIntegrations = (ws: string, enabled = true) =>
  useInfiniteQuery({
    queryKey: integrationKeys.all(ws),
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api<IntegrationList>("GET", pageParam ? `${base(ws)}?cursor=${encodeURIComponent(pageParam)}` : base(ws)),
    getNextPageParam: (page) => page.nextCursor,
  });

function useWrite<T, R>(ws: string, run: (body: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    gcTime: 0,
    onSettled: () => qc.invalidateQueries({ queryKey: integrationKeys.all(ws) }),
  });
}

export const useConnectIntegration = (ws: string) =>
  useWrite<CreateIntegrationRequest, IntegrationConnection>(ws, (body) => api("POST", base(ws), body));
export const useUpdateIntegration = (ws: string) =>
  useWrite<{ connection: IntegrationConnection; patch: UpdateIntegrationRequest }, IntegrationConnection>(
    ws,
    ({ connection, patch }) => api("PATCH", `${base(ws)}/${connection.id}`, patch, ifMatch(connection.revision)),
  );
export const useCheckIntegration = (ws: string) =>
  useWrite<string, IntegrationConnection>(ws, (id) => api("POST", `${base(ws)}/${id}/check`, {}));
export const useDisconnectIntegration = (ws: string) =>
  useWrite<string, void>(ws, (id) => api("DELETE", `${base(ws)}/${id}`));
