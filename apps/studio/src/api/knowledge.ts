import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { type KnowledgeSummary, KnowledgeSummary as Summary } from "@wakeel/contracts/browser";
import { api } from "@wakeel/web/api";

export const knowledgePath = (ws: string, bot: string) => `/v1/workspaces/${ws}/bots/${bot}/knowledge-bases`;

/**
 * A cursor-paginated knowledge list. `poll` refetches every few seconds, or, as a function, at the
 * interval the rows loaded so far call for (fast while something is being read).
 */
export function useKnowledgePage<T>(
  path: string,
  parse: (raw: unknown) => T,
  enabled = true,
  poll: boolean | ((rows: T[]) => number) = false,
) {
  return useInfiniteQuery({
    queryKey: ["knowledge", path],
    queryFn: async ({ pageParam }) => {
      const page = await api<{ data: unknown[]; nextCursor: string | null }>(
        "GET",
        `${path}?limit=50${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      );
      return { ...page, data: page.data.map(parse) };
    },
    enabled,
    initialPageParam: "",
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    ...(poll === true
      ? { refetchInterval: 3000 }
      : poll
        ? {
            refetchInterval: (query: { state: { data?: { pages: { data: T[] }[] } } }) =>
              poll(query.state.data?.pages.flatMap((p) => p.data) ?? []),
          }
        : {}),
  });
}

export function useKnowledgeBase(ws: string, bot: string, id: string | undefined) {
  const path = `${knowledgePath(ws, bot)}/${id ?? ""}`;
  return useQuery({
    queryKey: ["knowledge", path, "item"],
    enabled: Boolean(id),
    queryFn: async () => Summary.parse(await api("GET", path)),
  });
}

export function useKnowledgeBases(ws: string, bot: string) {
  return useKnowledgePage<KnowledgeSummary>(knowledgePath(ws, bot), (raw) => Summary.parse(raw), Boolean(ws && bot));
}

/**
 * Downloads an uploaded file (ADR-099 §7): the API answers a short-lived presigned link with the
 * file's own name as the attachment name, and the browser saves it. Nothing passes through memory.
 */
export async function downloadFile(ws: string, fileId: string): Promise<void> {
  const link = await api<{ url: string }>("GET", `/v1/workspaces/${ws}/files/${fileId}/download`);
  const a = document.createElement("a");
  a.href = link.url;
  a.rel = "noopener";
  a.click();
}
