import { ArrowCounterClockwise, Trash } from "@phosphor-icons/react";
import { Button, Dialog, EmptyState, Field, Input, Skeleton } from "@wakeel/ui";
import { useState } from "react";
import { useLocale, useT } from "../i18n";
import { ProblemBanner } from "../shell/ProblemBanner";
import { type ArchivedAgent, useAgentLifecycle, useArchivedAgents } from "./api";
import { AgentAvatar } from "./appearance";
import { ago, confirmsName, purgeLabel } from "./home-model";

/**
 * ADR-090: archive first, delete later. Archiving stops the agent on every channel at once and
 * keeps everything for 30 days; only an archived agent can be deleted for good, and that asks for
 * its name.
 */

export function ArchiveAgentDialog({
  workspaceId,
  agent,
  live,
  onClose,
  onArchived,
}: {
  workspaceId: string;
  agent: { botId: string; name: string };
  /** Published: customers are talking to it now, so the dialog says they will stop getting replies. */
  live: boolean;
  onClose: () => void;
  onArchived?: () => void;
}) {
  const t = useT();
  const { archive } = useAgentLifecycle(workspaceId);
  return (
    <Dialog
      open
      title={t("agentsHome.archive.title")}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("agentsHome.archive.cancel")}</Button>
          <Button
            variant="danger"
            disabled={archive.isPending}
            onClick={() =>
              archive.mutate(agent.botId, {
                onSuccess: () => {
                  onClose();
                  onArchived?.();
                },
              })
            }
          >
            {t("agentsHome.archive.confirm")}
          </Button>
        </>
      }
    >
      <p className="text-body text-primary">
        <span dir="auto" className="font-semibold">
          {agent.name}
        </span>{" "}
        {t("agentsHome.archive.moves")}
      </p>
      <ul className="flex list-disc flex-col gap-2 ps-7 text-body text-secondary">
        {live ? <li>{t("agentsHome.archive.stops")}</li> : null}
        <li>{t("agentsHome.archive.kept")}</li>
        <li>{t("agentsHome.archive.restore")}</li>
      </ul>
      {archive.isError ? <ProblemBanner error={archive.error} /> : null}
    </Dialog>
  );
}

function DeleteAgentDialog({
  workspaceId,
  agent,
  onClose,
}: {
  workspaceId: string;
  agent: ArchivedAgent;
  onClose: () => void;
}) {
  const t = useT();
  const { remove } = useAgentLifecycle(workspaceId);
  const [typed, setTyped] = useState("");
  const ok = confirmsName(typed, agent.name);
  return (
    <Dialog
      open
      title={t("agentsHome.delete.title")}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      footer={
        <>
          <Button onClick={onClose}>{t("agentsHome.archive.cancel")}</Button>
          <Button
            variant="danger"
            disabled={!ok || remove.isPending}
            onClick={() => remove.mutate(agent.botId, { onSuccess: onClose })}
          >
            {t("agentsHome.delete.confirm")}
          </Button>
        </>
      }
    >
      <p className="text-body text-secondary">{t("agentsHome.delete.body")}</p>
      <p className="text-body text-primary">
        {t("agentsHome.delete.typePrompt")}{" "}
        <bdi dir="auto" className="font-semibold">
          {agent.name}
        </bdi>
      </p>
      <Field label={t("agentsHome.delete.field")}>
        {(props) => (
          <Input
            {...props}
            dir="auto"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && ok && !remove.isPending) remove.mutate(agent.botId, { onSuccess: onClose });
            }}
          />
        )}
      </Field>
      {remove.isError ? <ProblemBanner error={remove.error} /> : null}
    </Dialog>
  );
}

/** The Archived view on the Agents page: restore, or delete for good. */
export function ArchivedAgents({ workspaceId, canManage }: { workspaceId: string; canManage: boolean }) {
  const { t, locale } = useLocale();
  const archived = useArchivedAgents(workspaceId);
  const { restore } = useAgentLifecycle(workspaceId);
  const [deleting, setDeleting] = useState<ArchivedAgent>();

  if (archived.isPending) {
    return (
      <div className="wk-dashboard-table flex flex-col gap-6 p-7" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="flex items-center gap-5">
            <Skeleton className="size-tile-lg rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-11" />
              <Skeleton className="h-3 w-10" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (archived.isError) return <ProblemBanner error={archived.error} />;
  const list = archived.data ?? [];
  if (list.length === 0) {
    return (
      <div className="wk-dashboard-table">
        <EmptyState title={t("agentsHome.archived.empty.title")} detail={t("agentsHome.archived.empty.detail")} />
      </div>
    );
  }
  return (
    <>
      <ul className="wk-dashboard-table flex flex-col" aria-label={t("agentsHome.archived.list")}>
        {list.map((a) => (
          <li key={a.botId} className="flex items-center gap-5 border-b border-hairline px-7 py-6 last:border-b-0">
            <AgentAvatar appearance={a.appearance} botId={a.botId} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span dir="auto" className="max-w-full self-start truncate text-body font-semibold text-primary">
                {a.name}
              </span>
              <span className="text-small text-tertiary">
                {t("agentsHome.archived.when", { when: ago(a.archivedAt, locale), purge: purgeLabel(a.purgeAt, t) })}
              </span>
            </div>
            {canManage ? (
              <div className="flex shrink-0 items-center gap-4">
                <Button
                  size="compact"
                  icon={<ArrowCounterClockwise className="size-icon" />}
                  disabled={restore.isPending && restore.variables === a.botId}
                  onClick={() => restore.mutate(a.botId)}
                >
                  {t("agentsHome.archived.restore")}
                </Button>
                <Button
                  size="compact"
                  variant="danger"
                  icon={<Trash className="size-icon" />}
                  aria-label={t("agentsHome.archived.deleteAgent", { name: a.name })}
                  onClick={() => setDeleting(a)}
                >
                  {t("agentsHome.archived.delete")}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {restore.isError ? <ProblemBanner error={restore.error} /> : null}
      {deleting ? (
        <DeleteAgentDialog workspaceId={workspaceId} agent={deleting} onClose={() => setDeleting(undefined)} />
      ) : null}
    </>
  );
}
