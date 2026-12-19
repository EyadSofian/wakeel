import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateCustomFieldRequest,
  CreateDealRequest,
  CreateLabelRequest,
  CreatePipelineRequest,
  CreateTaskRequest,
  CustomFieldDef,
  Deal,
  DealPage,
  DealSummary,
  Label,
  LostReason,
  Pipeline,
  Task,
  TaskPage,
  TaskSummary,
  TimelineItem,
  UpdatePipelineRequest,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/** The CRM screens' calls (ADR-115). Documents carry a revision that goes back as `If-Match`. */
const base = (ws: string) => `/v1/workspaces/${ws}`;
const ifMatch = (revision: number) => ({ "if-match": `"${revision}"` });

export const crmKeys = {
  all: (ws: string) => ["crm", ws] as const,
  pipelines: (ws: string) => ["crm", ws, "pipelines"] as const,
  deals: (ws: string, key: string) => ["crm", ws, "deals", key] as const,
  deal: (ws: string, id: string) => ["crm", ws, "deal", id] as const,
  summary: (ws: string, pipelineId: string) => ["crm", ws, "summary", pipelineId] as const,
  tasks: (ws: string, key: string) => ["crm", ws, "tasks", key] as const,
  taskSummary: (ws: string) => ["crm", ws, "task-summary"] as const,
  reasons: (ws: string) => ["crm", ws, "reasons"] as const,
  labels: (ws: string) => ["crm", ws, "labels"] as const,
  fields: (ws: string) => ["crm", ws, "fields"] as const,
};

/** Minutes east of UTC, so the server ends "today" at the member's midnight. */
const tz = () => -new Date().getTimezoneOffset();

export const usePipelines = (ws: string) =>
  useQuery({
    queryKey: crmKeys.pipelines(ws),
    queryFn: () => api<{ data: Pipeline[] }>("GET", `${base(ws)}/pipelines`).then((p) => p.data),
  });

export function useDeals(
  ws: string,
  filter: { pipelineId?: string; status?: string; needsAttention?: boolean; search?: string },
) {
  const key = JSON.stringify(filter);
  return useInfiniteQuery({
    queryKey: crmKeys.deals(ws, key),
    enabled: filter.pipelineId !== undefined,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "100" });
      if (filter.pipelineId) q.set("pipelineId", filter.pipelineId);
      if (filter.status) q.set("status", filter.status);
      if (filter.needsAttention) q.set("needsAttention", "true");
      if (filter.search) q.set("search", filter.search);
      if (pageParam) q.set("cursor", pageParam);
      return api<DealPage>("GET", `${base(ws)}/deals?${q}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export const useDealSummary = (ws: string, pipelineId: string | undefined) =>
  useQuery({
    enabled: pipelineId !== undefined,
    queryKey: crmKeys.summary(ws, pipelineId ?? ""),
    queryFn: () => api<DealSummary>("GET", `${base(ws)}/deals/summary?pipelineId=${pipelineId}`),
  });

export const useDeal = (ws: string, id: string | undefined) =>
  useQuery({
    enabled: id !== undefined,
    queryKey: crmKeys.deal(ws, id ?? ""),
    queryFn: () => api<Deal>("GET", `${base(ws)}/deals/${id}`),
  });

export const useTimeline = (ws: string, id: string | undefined) =>
  useQuery({
    enabled: id !== undefined,
    queryKey: [...crmKeys.deal(ws, id ?? ""), "timeline"],
    queryFn: () => api<{ data: TimelineItem[] }>("GET", `${base(ws)}/deals/${id}/timeline`).then((p) => p.data),
  });

function useCrmWrite<T, R>(ws: string, run: (body: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSettled: () => qc.invalidateQueries({ queryKey: crmKeys.all(ws) }) });
}

export const useCreateDeal = (ws: string) =>
  useCrmWrite<CreateDealRequest, Deal>(ws, (body) => api("POST", `${base(ws)}/deals`, body));

/** One mutation for every deal action: the path, the body and the revision the editor saw. */
export const useDealAction = (ws: string, deal: Pick<Deal, "id" | "revision"> | undefined) =>
  useCrmWrite<{ path: string; method?: "POST" | "PUT" | "PATCH"; body?: unknown }, Deal>(
    ws,
    ({ path, method, body }) => {
      if (!deal) throw new Error("no deal is open");
      return api<Deal>(method ?? "POST", `${base(ws)}/deals/${deal.id}/${path}`, body ?? {}, ifMatch(deal.revision));
    },
  );

/**
 * Moves a deal to another stage from the board (drag and drop or the keyboard). The revision is the
 * one on the card, so a deal someone else changed in the meantime is refused, not overwritten.
 * Stage requirements apply as in the deal sheet; a refusal names what is missing.
 */
export const useMoveDeal = (ws: string) =>
  useCrmWrite<{ deal: Pick<Deal, "id" | "revision">; toStageId: string }, Deal>(ws, ({ deal, toStageId }) =>
    api<Deal>(
      "POST",
      `${base(ws)}/deals/${deal.id}/stage`,
      { toStageId, overrideRequirements: false },
      ifMatch(deal.revision),
    ),
  );

export const useAddNote = (ws: string, dealId: string) =>
  useCrmWrite<string, unknown>(ws, (body) => api("POST", `${base(ws)}/deals/${dealId}/notes`, { body }));

export const useTasks = (
  ws: string,
  filter: { scope: "mine" | "team" | "all"; due?: string; includeDone?: boolean; dealId?: string },
) =>
  useQuery({
    queryKey: crmKeys.tasks(ws, JSON.stringify(filter)),
    refetchInterval: 30_000,
    queryFn: () => {
      const q = new URLSearchParams({ scope: filter.scope, limit: "100", tzOffsetMinutes: String(tz()) });
      if (filter.due) q.set("due", filter.due);
      if (filter.includeDone) q.set("includeDone", "true");
      if (filter.dealId) q.set("dealId", filter.dealId);
      return api<TaskPage>("GET", `${base(ws)}/tasks?${q}`).then((p) => p.data);
    },
  });

export const useTaskSummary = (ws: string) =>
  useQuery({
    queryKey: crmKeys.taskSummary(ws),
    refetchInterval: 30_000,
    queryFn: () => api<TaskSummary>("GET", `${base(ws)}/tasks/summary?tzOffsetMinutes=${tz()}`),
  });

export const useCreateTask = (ws: string) =>
  useCrmWrite<CreateTaskRequest, Task>(ws, (body) => api("POST", `${base(ws)}/tasks`, body));

export const useTaskAction = (ws: string) =>
  useCrmWrite<{ task: Pick<Task, "id" | "revision">; path: "complete" | "cancel" | "reopen"; body?: unknown }, Task>(
    ws,
    ({ task, path, body }) => api("POST", `${base(ws)}/tasks/${task.id}/${path}`, body ?? {}, ifMatch(task.revision)),
  );

export const useLostReasons = (ws: string) =>
  useQuery({
    queryKey: crmKeys.reasons(ws),
    queryFn: () => api<{ data: LostReason[] }>("GET", `${base(ws)}/lost-reasons`).then((p) => p.data),
  });

export const useLabels = (ws: string) =>
  useQuery({
    queryKey: crmKeys.labels(ws),
    queryFn: () => api<{ data: Label[] }>("GET", `${base(ws)}/labels?usage=true`).then((p) => p.data),
  });

export const useCustomFields = (ws: string) =>
  useQuery({
    queryKey: crmKeys.fields(ws),
    queryFn: () => api<{ data: CustomFieldDef[] }>("GET", `${base(ws)}/custom-fields`).then((p) => p.data),
  });

export const useCreatePipeline = (ws: string) =>
  useCrmWrite<CreatePipelineRequest, Pipeline>(ws, (body) => api("POST", `${base(ws)}/pipelines`, body));
export const useUpdatePipeline = (ws: string) =>
  useCrmWrite<{ pipeline: Pick<Pipeline, "id" | "revision">; body: UpdatePipelineRequest }, Pipeline>(
    ws,
    ({ pipeline, body }) => api("PUT", `${base(ws)}/pipelines/${pipeline.id}`, body, ifMatch(pipeline.revision)),
  );
export const useSetDefaultPipeline = (ws: string) =>
  useCrmWrite<string, Pipeline>(ws, (id) => api("POST", `${base(ws)}/pipelines/${id}/default`));
export const useCreateLabel = (ws: string) =>
  useCrmWrite<CreateLabelRequest, Label>(ws, (body) => api("POST", `${base(ws)}/labels`, body));
export const useDeleteLabel = (ws: string) =>
  useCrmWrite<Pick<Label, "id" | "revision">, void>(ws, (l) =>
    api("DELETE", `${base(ws)}/labels/${l.id}`, undefined, ifMatch(l.revision)),
  );
export const useCreateCustomField = (ws: string) =>
  useCrmWrite<CreateCustomFieldRequest, CustomFieldDef>(ws, (body) => api("POST", `${base(ws)}/custom-fields`, body));
export const useArchiveCustomField = (ws: string) =>
  useCrmWrite<string, void>(ws, (id) => api("DELETE", `${base(ws)}/custom-fields/${id}`));
export const useCreateReason = (ws: string) =>
  useCrmWrite<{ code: string; label: string; labelAr: string }, LostReason>(ws, (body) =>
    api("POST", `${base(ws)}/lost-reasons`, body),
  );
export const useUpdateReason = (ws: string) =>
  useCrmWrite<{ id: string; label: string; labelAr: string; active: boolean }, LostReason>(ws, ({ id, ...body }) =>
    api("PUT", `${base(ws)}/lost-reasons/${id}`, body),
  );
