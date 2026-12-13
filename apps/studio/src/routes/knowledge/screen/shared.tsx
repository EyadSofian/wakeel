// What every part of the knowledge screen shares: the list's address, writes that refresh the cache, loading and paging.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, Skeleton } from "@wakeel/ui";
import { useT } from "../../../i18n";

export const home = "/w/$workspaceId/b/$botId/knowledge" as const;

export function useKnowledgeWrite<T>(action: (input: T) => Promise<unknown>, onSuccess?: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["knowledge"] });
      onSuccess?.();
    },
  });
}
export function Pending() {
  const t = useT();
  return (
    <div role="status" aria-label={t("knowledge.loading")}>
      <Skeleton className="h-control-lg w-full" />
    </div>
  );
}
export function More({ next, busy, load }: { next: boolean; busy: boolean; load: () => void }) {
  const t = useT();
  return next ? (
    <Button type="button" disabled={busy} onClick={load}>
      {t("knowledge.loadMore")}
    </Button>
  ) : null;
}
