import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AgentActivity,
  AgentAppearance,
  AgentRunEvent,
  AgentSpec,
  type ApprovalDecision,
  type AuditEntryResponse,
  type FieldError,
  type McpToolsRequest,
  McpToolsResponse,
  TurnId,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { z } from "zod";

/**
 * The agent routes of the API (ADR-079), as typed calls and query hooks. Specs are parsed with
 * their schema on the way in, so a screen never renders a document the runtime would refuse.
 */

export const agentPaths = {
  list: (ws: string) => `/v1/workspaces/${ws}/agents`,
  draft: (ws: string, botId: string) => `/v1/workspaces/${ws}/bots/${botId}/agent`,
  test: (ws: string, botId: string, chat: string) => `/v1/workspaces/${ws}/bots/${botId}/agent/test/${chat}`,
  emulator: (ws: string, botId: string) => `/v1/workspaces/${ws}/bots/${botId}/emulator`,
};

export const AgentListItem = z.object({
  botId: z.string(),
  name: z.string(),
  summary: z.string(),
  appearance: AgentAppearance.nullable().default(null),
  model: z.string(),
  knowledge: z.number(),
  tools: z.number(),
  subagents: z.number(),
  publishedVersionId: z.string().nullable(),
  updatedAt: z.string(),
});
export type AgentListItem = z.infer<typeof AgentListItem>;

export interface AgentDraftView {
  botId: string;
  rev: number;
  spec: AgentSpec;
  updatedAt: string;
  publishedVersionId: string | null;
  issues: FieldError[];
}

export const AgentRun = z.object({
  turnId: z.string(),
  conversationId: z.string(),
  mode: z.enum(["live", "emulator", "eval"]),
  startedAt: z.string(),
  status: z.enum(["completed", "waiting_approval", "stopped", "failed", "running"]),
  ms: z.number().nullable(),
  input: z.string(),
  tokens: z.object({ input: z.number(), output: z.number() }).nullable(),
  toolCalls: z.number(),
  errors: z.number(),
});
export type AgentRun = z.infer<typeof AgentRun>;

export const RunDetail = z.object({
  turnId: z.string(),
  conversationId: z.string(),
  events: z.array(AgentRunEvent),
  messages: z.array(
    z.object({
      id: z.string(),
      direction: z.enum(["in", "out"]),
      payload: z.record(z.string(), z.unknown()),
      turnId: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
});
export type RunDetail = z.infer<typeof RunDetail>;

export const agentKeys = {
  list: (ws: string) => ["agents", ws] as const,
  draft: (ws: string, botId: string) => ["agent", ws, botId] as const,
  runs: (ws: string, botId: string, filter: string) => ["agent", ws, botId, "runs", filter] as const,
  run: (ws: string, botId: string, turnId: string) => ["agent", ws, botId, "run", turnId] as const,
};

/** Each agent's live messages and errors per day, for the home cards (two weeks, oldest first). */
export function useAgentActivity(ws: string) {
  return useQuery({
    queryKey: [...agentKeys.list(ws), "activity"],
    queryFn: async () => AgentActivity.parse(await api("GET", `/v1/workspaces/${ws}/agents/activity`)),
  });
}

/** The workspace's latest audit entries; refused (403) for roles without audit access. */
export function useRecentActivity(ws: string) {
  return useQuery({
    queryKey: ["workspace", ws, "audit", "recent"],
    queryFn: () =>
      api<{ data: AuditEntryResponse[] }>("GET", `/v1/workspaces/${ws}/audit-log?limit=8`).then((p) => p.data),
  });
}

export function useAgents(ws: string, enabled = true) {
  return useQuery({
    queryKey: agentKeys.list(ws),
    enabled,
    queryFn: async () => z.object({ data: z.array(AgentListItem) }).parse(await api("GET", agentPaths.list(ws))).data,
  });
}

/** ADR-090: an archived agent, and when the worker deletes it for good. */
export const ArchivedAgent = z.object({
  botId: z.string(),
  name: z.string(),
  appearance: AgentAppearance.nullable().default(null),
  archivedAt: z.string(),
  purgeAt: z.string(),
});
export type ArchivedAgent = z.infer<typeof ArchivedAgent>;

const archivedKey = (ws: string) => [...agentKeys.list(ws), "archived"] as const;

export function useArchivedAgents(ws: string, enabled = true) {
  return useQuery({
    queryKey: archivedKey(ws),
    enabled,
    queryFn: async () =>
      z.object({ data: z.array(ArchivedAgent) }).parse(await api("GET", `/v1/workspaces/${ws}/agents/archived`)).data,
  });
}

/**
 * Archive, restore and permanent delete (ADR-090). Each one refreshes both lists, the workspace
 * (its agent count) and the activity panel, since all of them change.
 */
export function useAgentLifecycle(ws: string) {
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: agentKeys.list(ws) });
    void client.invalidateQueries({ queryKey: ["workspace", ws] });
  };
  const bot = (botId: string) => `/v1/workspaces/${ws}/bots/${botId}`;
  return {
    archive: useMutation({
      mutationFn: (botId: string) => api("POST", `${bot(botId)}/archive`),
      onSuccess: refresh,
    }),
    restore: useMutation({
      mutationFn: (botId: string) => api("POST", `${bot(botId)}/restore`),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (botId: string) => api("DELETE", bot(botId)),
      onSuccess: refresh,
    }),
  };
}

export async function loadAgentDraft(ws: string, botId: string): Promise<AgentDraftView> {
  const raw = await api<Omit<AgentDraftView, "spec"> & { spec: unknown }>("GET", agentPaths.draft(ws, botId));
  return { ...raw, spec: AgentSpec.parse(raw.spec) };
}

export async function saveAgentDraft(ws: string, botId: string, rev: number, spec: AgentSpec) {
  const raw = await api<{ rev: number; spec: unknown; updatedAt: string }>(
    "PUT",
    agentPaths.draft(ws, botId),
    { spec },
    { "if-match": `"${rev}"` },
  );
  return { rev: raw.rev, spec: AgentSpec.parse(raw.spec), updatedAt: raw.updatedAt };
}

export async function askArchitect(
  ws: string,
  botId: string,
  rev: number,
  description: string,
  mode: "new" | "change",
) {
  const raw = await api<{ rev: number; spec: unknown; updatedAt: string; notes: string }>(
    "POST",
    `${agentPaths.draft(ws, botId)}/architect`,
    { description, mode },
    { "if-match": `"${rev}"` },
  );
  return { rev: raw.rev, spec: AgentSpec.parse(raw.spec), updatedAt: raw.updatedAt, notes: raw.notes };
}

export function useCreateAgent(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { name?: string; description?: string }) =>
      api<{ botId: string; rev: number; spec: unknown }>("POST", agentPaths.list(ws), body),
    onSuccess: () => qc.invalidateQueries({ queryKey: agentKeys.list(ws) }),
  });
}

export function usePublishAgent(ws: string, botId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { label: string; notes?: string }) =>
      api<{ id: string; number: number }>("POST", `${agentPaths.draft(ws, botId)}/publish`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: agentKeys.list(ws) });
      void qc.invalidateQueries({ queryKey: agentKeys.draft(ws, botId) });
    },
  });
}

/** ADR-109 §4: the MCP server's tools, ready to pin. Nothing is stored until the builder saves. */
export function useLoadMcpTools(ws: string, botId: string) {
  return useMutation({
    mutationFn: async (body: z.input<typeof McpToolsRequest>) =>
      McpToolsResponse.parse(await api<unknown>("POST", `${agentPaths.draft(ws, botId)}/mcp/tools`, body)),
  });
}

export function useAgentRuns(ws: string, botId: string, failedOnly: boolean) {
  return useQuery({
    queryKey: agentKeys.runs(ws, botId, failedOnly ? "failed" : "all"),
    queryFn: async () =>
      z
        .object({ data: z.array(AgentRun) })
        .parse(await api("GET", `${agentPaths.draft(ws, botId)}/runs${failedOnly ? "?status=failed" : ""}`)).data,
    refetchInterval: 10_000,
  });
}

export function useAgentRun(ws: string, botId: string, turnId: string | undefined) {
  return useQuery({
    queryKey: agentKeys.run(ws, botId, turnId ?? "none"),
    enabled: turnId !== undefined,
    queryFn: async () => RunDetail.parse(await api("GET", `${agentPaths.draft(ws, botId)}/runs/${turnId}`)),
  });
}

export async function fetchRun(ws: string, botId: string, turnId: string): Promise<RunDetail> {
  return RunDetail.parse(await api("GET", `${agentPaths.draft(ws, botId)}/runs/${turnId}`));
}

export async function sendApproval(ws: string, botId: string, chat: string, decisions: ApprovalDecision[]) {
  return api("POST", `${agentPaths.test(ws, botId, chat)}/approval`, { decisions });
}

const LiveFrame = z.object({ turnId: TurnId, event: AgentRunEvent });
export type LiveFrame = z.infer<typeof LiveFrame>;

/**
 * The test chat's live run view: an `EventSource` on the agent's events for one test conversation.
 * Same-origin, so the session cookie goes with it; GET needs no CSRF token. Closing it is the caller's.
 */
export function openAgentEvents(
  ws: string,
  botId: string,
  chat: string,
  onFrame: (frame: LiveFrame) => void,
): () => void {
  const source = new EventSource(`${agentPaths.test(ws, botId, chat)}/events`);
  source.addEventListener("agent", (e) => {
    try {
      const parsed = LiveFrame.safeParse(JSON.parse((e as MessageEvent<string>).data));
      if (parsed.success) onFrame(parsed.data);
    } catch {
      // A malformed frame is skipped; the stored run is the record.
    }
  });
  return () => source.close();
}
