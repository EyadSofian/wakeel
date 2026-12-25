import { useMutation, useQuery } from "@tanstack/react-query";
import type { DatabaseRows, DatabaseTables, TryDatabaseQuery } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/** Looking into a connected database (ADR-137 §5). Rows are shown once and never cached. */
const base = (ws: string, id: string) => `/v1/workspaces/${ws}/integrations/${id}`;

export const useDatabaseTables = (ws: string, connectionId: string, enabled: boolean) =>
  useQuery({
    queryKey: ["database-tables", ws, connectionId],
    enabled: enabled && connectionId !== "",
    queryFn: () => api<DatabaseTables>("GET", `${base(ws, connectionId)}/tables`),
    staleTime: 60_000,
    retry: false,
  });

export const useTryQuery = (ws: string, connectionId: string) =>
  useMutation({
    gcTime: 0,
    mutationFn: (body: TryDatabaseQuery) => api<DatabaseRows>("POST", `${base(ws, connectionId)}/query`, body),
  });
