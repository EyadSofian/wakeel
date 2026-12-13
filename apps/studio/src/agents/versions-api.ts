import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AgentSpec, RestoreResponse, VersionSummary } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { z } from "zod";
import { agentKeys } from "./api";

/**
 * An agent's versions (ADR-099 §1): the published history, one version's spec, rolling back and
 * restoring. Publishing stays in the agent routes (`usePublishAgent`).
 */

const base = (ws: string, botId: string) => `/v1/workspaces/${ws}/bots/${botId}/versions`;

export const versionKeys = {
  list: (ws: string, botId: string) => [...agentKeys.draft(ws, botId), "versions"] as const,
  one: (ws: string, botId: string, versionId: string) => [...agentKeys.draft(ws, botId), "version", versionId] as const,
};

const VersionPage = z.object({ data: z.array(VersionSummary), nextCursor: z.string().nullable() });
const AgentVersion = VersionSummary.extend({ definition: AgentSpec });
export type AgentVersion = z.infer<typeof AgentVersion>;

/** Newest first, 20 at a time; `fetchNextPage` continues below the last number shown. */
export function useVersions(ws: string, botId: string) {
  return useInfiniteQuery({
    queryKey: versionKeys.list(ws, botId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      VersionPage.parse(
        await api("GET", `${base(ws, botId)}?limit=20${pageParam === undefined ? "" : `&cursor=${pageParam}`}`),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** The version published just before version `number`, or null for the first one. */
export function usePreviousVersion(ws: string, botId: string, number: number) {
  return useQuery({
    queryKey: [...versionKeys.list(ws, botId), "before", number],
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () =>
      VersionPage.parse(await api("GET", `${base(ws, botId)}?limit=1&cursor=${number}`)).data[0] ?? null,
  });
}

/** One version with its spec. Versions never change, so it is fetched once. */
export function useVersion(ws: string, botId: string, versionId: string | undefined) {
  return useQuery({
    queryKey: versionKeys.one(ws, botId, versionId ?? "none"),
    enabled: versionId !== undefined,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async () => AgentVersion.parse(await api("GET", `${base(ws, botId)}/${versionId}`)),
  });
}

/** Rolling back moves the live pointer; restoring rewrites the draft. Both refresh the list and the draft. */
export function useVersionActions(ws: string, botId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: versionKeys.list(ws, botId) });
    void qc.invalidateQueries({ queryKey: agentKeys.list(ws) });
  };
  return {
    rollback: useMutation({
      mutationFn: async (versionId: string) =>
        VersionSummary.parse(await api("POST", `${base(ws, botId)}/${versionId}/rollback`, {})),
      onSuccess: refresh,
    }),
    restore: useMutation({
      mutationFn: async (versionId: string) =>
        RestoreResponse.parse(await api("POST", `${base(ws, botId)}/${versionId}/restore`, {})),
      onSuccess: refresh,
    }),
  };
}
