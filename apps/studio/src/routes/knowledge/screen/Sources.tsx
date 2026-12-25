// The Sources tab: every source of a base, with sync, download and remove.
import { useMutation } from "@tanstack/react-query";
import { KnowledgeSourceSummary } from "@wakeel/contracts/browser";
import { Button, Dialog } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { useState } from "react";
import { downloadFile, useKnowledgePage } from "../../../api/knowledge";
import { useT } from "../../../i18n";
import { ProblemBanner } from "../../../shell/ProblemBanner";
import { AddKnowledge } from "../AddKnowledge";
import { IngestActivity } from "../IngestActivity";
import { activity, pollEvery } from "../ingest";
import { SourceCard } from "../SourceCard";
import { NewSource } from "./NewSource";
import { More, Pending, useKnowledgeWrite } from "./shared";

export function Sources({ path, workspaceId, botId }: { path: string; workspaceId: string; botId: string }) {
  const t = useT();
  const sources = useKnowledgePage(
    `${path}/sources`,
    (raw) => KnowledgeSourceSummary.parse(raw),
    true,
    (rows) => pollEvery(activity(rows)),
  );
  const rows = sources.data?.pages.flatMap((p) => p.data) ?? [];
  const [adding, setAdding] = useState(false);
  const [remove, setRemove] = useState<KnowledgeSourceSummary>();
  const sync = useKnowledgeWrite((id: string) => api("POST", `${path}/sources/${id}/sync`));
  const download = useMutation({ mutationFn: (fileId: string) => downloadFile(workspaceId, fileId) });
  const del = useKnowledgeWrite(
    (s: KnowledgeSourceSummary) => api("DELETE", `${path}/sources/${s.id}`, undefined, { "if-match": s.revision }),
    () => setRemove(undefined),
  );
  return (
    <>
      <AddKnowledge
        workspaceId={workspaceId}
        botId={botId}
        sourcesPath={`${path}/sources`}
        compact={rows.length > 0}
        onMore={() => setAdding(true)}
      />
      {sync.isError && <ProblemBanner error={sync.error} />}
      {download.isError && <ProblemBanner error={download.error} />}
      {sources.isError ? (
        <ProblemBanner error={sources.error} />
      ) : sources.isPending ? (
        <Pending />
      ) : !rows.length ? (
        <p className="text-body text-secondary">{t("knowledge.sources.empty")}</p>
      ) : (
        <section aria-label={t("knowledge.sources.label")} className="wk-activity-clearance flex flex-col gap-4">
          {rows.map((s) => (
            <SourceCard
              key={s.id}
              source={s}
              syncing={sync.isPending && sync.variables === s.id}
              onSync={() => sync.mutate(s.id)}
              onRemove={() => setRemove(s)}
              {...(s.fileId ? { onDownload: () => s.fileId && download.mutate(s.fileId) } : {})}
            />
          ))}
        </section>
      )}
      <More next={sources.hasNextPage} busy={sources.isFetchingNextPage} load={() => void sources.fetchNextPage()} />
      <IngestActivity activity={sources.data ? activity(rows) : undefined} />
      {adding && <NewSource path={path} workspaceId={workspaceId} close={() => setAdding(false)} />}
      {remove && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setRemove(undefined);
          }}
          title={t("knowledge.remove.title")}
          description={t("knowledge.remove.body")}
          footer={
            <>
              <Button onClick={() => setRemove(undefined)}>{t("knowledge.cancel")}</Button>
              <Button variant="danger" disabled={del.isPending} onClick={() => del.mutate(remove)}>
                {t("knowledge.remove.confirm")}
              </Button>
            </>
          }
        >
          {del.isError && <ProblemBanner error={del.error} />}
          <p dir="auto">{remove.label}</p>
        </Dialog>
      )}
    </>
  );
}
