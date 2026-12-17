import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type PublishWorkspaceCard,
  WorkspaceCardId,
  type WorkspaceCardLiveTest,
  type WorkspaceCardTest,
  WorkspaceCardVersion,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { z } from "zod";

const path = (workspaceId: string) => `/v1/workspaces/${workspaceId}/workspace-cards`;
const key = (workspaceId: string) => ["workspace-cards", workspaceId];
const Page = z.object({ data: z.array(WorkspaceCardVersion), next: WorkspaceCardId.nullable() });
const Passed = z.object({ passed: z.literal(true) });

export function useWorkspaceCards(workspaceId: string) {
  return useInfiniteQuery({
    queryKey: key(workspaceId),
    queryFn: async ({ pageParam }) =>
      Page.parse(await api("GET", `${path(workspaceId)}${pageParam ? `?after=${pageParam}` : ""}`)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next ?? undefined,
  });
}

export function useWorkspaceCardActions(workspaceId: string, botId: string) {
  const client = useQueryClient();
  const test = useMutation({
    mutationFn: async (fixture: WorkspaceCardTest) =>
      Passed.parse(await api("POST", `${path(workspaceId)}/test`, fixture)),
  });
  const publish = useMutation({
    mutationFn: async (body: z.input<typeof PublishWorkspaceCard>) =>
      WorkspaceCardVersion.parse(await api("POST", path(workspaceId), body)),
    onSuccess: () => client.invalidateQueries({ queryKey: key(workspaceId) }),
  });
  const live = useMutation({
    mutationFn: async (sample: WorkspaceCardLiveTest) =>
      Passed.parse(
        await api("POST", `/v1/workspaces/${workspaceId}/bots/${botId}/agent/workspace-cards/live-test`, sample),
      ),
  });
  return { test, live, publish };
}
