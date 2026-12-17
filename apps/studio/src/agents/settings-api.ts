import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AgentExport, type ConfigEnv, ConfigVariableResponse, type DroppedReference } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";
import { z } from "zod";
import { agentKeys } from "./api";

/**
 * Agent → Settings (ADR-099 §2–3): an agent's secret values per environment, which the API never
 * returns, and its export and import. Values go out once, over the same CSRF-protected calls as
 * every other write, and are never kept in client state after the dialog closes.
 */

const bot = (ws: string, botId: string) => `/v1/workspaces/${ws}/bots/${botId}`;
const configKey = (ws: string, botId: string) => [...agentKeys.draft(ws, botId), "config"] as const;

export function useAgentSecrets(ws: string, botId: string) {
  return useQuery({
    queryKey: configKey(ws, botId),
    queryFn: async () =>
      z.object({ data: z.array(ConfigVariableResponse) }).parse(await api("GET", `${bot(ws, botId)}/config`)).data,
  });
}

export function useSecretActions(ws: string, botId: string) {
  const qc = useQueryClient();
  const refresh = () => void qc.invalidateQueries({ queryKey: configKey(ws, botId) });
  const url = (env: ConfigEnv, key: string) => `${bot(ws, botId)}/config/${env}/${encodeURIComponent(key)}`;
  return {
    set: useMutation({
      mutationFn: (v: { env: ConfigEnv; key: string; value: string }) =>
        api<void>("PUT", url(v.env, v.key), { value: v.value }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (v: { env: ConfigEnv; key: string }) => api<void>("DELETE", url(v.env, v.key)),
      onSuccess: refresh,
    }),
  };
}

/** The agent's export file, parsed, so a broken response never reaches the person's disk. */
export async function fetchAgentExport(ws: string, botId: string): Promise<AgentExport> {
  return AgentExport.parse(await api("GET", `${bot(ws, botId)}/export`));
}

const ImportResult = z.object({
  bot: z.object({ id: z.string(), name: z.string() }),
  dropped: z.array(z.object({ kind: z.enum(["knowledge", "table", "workspace_card"]), name: z.string() })).default([]),
});

export function useImportAgent(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { name: string; slug: string; file: AgentExport }) =>
      ImportResult.parse(await api("POST", `/v1/workspaces/${ws}/bots/import`, v)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: agentKeys.list(ws) }),
  });
}

export type { DroppedReference };
