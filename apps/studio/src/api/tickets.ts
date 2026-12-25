import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CreateTicketRequest,
  Ticket,
  TicketCounts,
  TicketDetail,
  TicketPage,
  TicketView,
  UpdateTicketRequest,
} from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

/**
 * The tickets screens' calls (ADR-139). Kept under the inbox's key: a ticket moves with its
 * conversation, so whatever refreshes one refreshes the other.
 */
const base = (ws: string) => `/v1/workspaces/${ws}/tickets`;
const inbox = (ws: string) => ["inbox", ws] as const;
const key = (ws: string, ...rest: string[]) => [...inbox(ws), "tickets", ...rest] as const;

export const useTicketCounts = (ws: string) =>
  useQuery({ queryKey: key(ws, "counts"), queryFn: () => api<TicketCounts>("GET", `${base(ws)}/counts`) });

export const useTickets = (ws: string, view: TicketView) =>
  useInfiniteQuery({
    queryKey: key(ws, "list", view),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ view });
      if (pageParam) q.set("cursor", pageParam);
      return api<TicketPage>("GET", `${base(ws)}?${q}`);
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

export const useTicket = (ws: string, id: string | undefined) =>
  useQuery({
    enabled: id !== undefined,
    queryKey: key(ws, "one", id ?? ""),
    queryFn: () => api<TicketDetail>("GET", `${base(ws)}/${id}`),
  });

export type TicketChange =
  | { do: "update"; body: UpdateTicketRequest }
  | { do: "assign"; body: { membershipId: string | null } }
  | { do: "solve"; body: { solution?: string } }
  | { do: "reopen"; body: Record<string, never> };

/** Every change answers with the whole ticket, shown at once while the lists load again. */
export function useTicketChange(ws: string, ticket: Pick<Ticket, "id" | "revision">) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (c: TicketChange) =>
      c.do === "update"
        ? api<TicketDetail>("PATCH", `${base(ws)}/${ticket.id}`, c.body, { "if-match": `"${ticket.revision}"` })
        : api<TicketDetail>("POST", `${base(ws)}/${ticket.id}/${c.do}`, c.body),
    onSuccess: (next) => qc.setQueryData(key(ws, "one", next.id), next),
    onSettled: () => qc.invalidateQueries({ queryKey: inbox(ws) }),
  });
}

export function useCreateTicket(ws: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateTicketRequest) => api<TicketDetail>("POST", base(ws), body),
    onSuccess: () => qc.invalidateQueries({ queryKey: inbox(ws) }),
  });
}
