import { ArrowCounterClockwise, ClockCounterClockwise } from "@phosphor-icons/react";
import { Link } from "@tanstack/react-router";
import type { VersionSummary } from "@wakeel/contracts/browser";
import { Badge, Banner, Button, Dialog, EmptyState, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useMemo, useState } from "react";
import { useWorkspace } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { Page, PageHeader } from "../shell/PageHeader";
import { ProblemBanner } from "../shell/ProblemBanner";
import { SidePanel } from "../shell/SidePanel";
import { AgentActions } from "./AgentLayout";
import { useAgentCrumbs } from "./Breadcrumb";
import { useAgent } from "./store";
import { type AgentVersion, usePreviousVersion, useVersion, useVersionActions, useVersions } from "./versions-api";
import { type SpecChange, specChanges } from "./versions-model";

/**
 * Agent → Versions (ADR-099 §1): every published version, newest first. Opening one shows what it
 * changed against the version before it, and the two things a builder does with history: roll
 * back (make it live again) and restore (copy it into the draft). Both ask first.
 */
export function VersionsScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const versions = useVersions(workspaceId, botId);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const list = useMemo(() => versions.data?.pages.flatMap((p) => p.data) ?? [], [versions.data]);
  const when = useMemo(() => dateFormat(locale), [locale]);
  const crumbs = useAgentCrumbs(workspaceId, botId);
  const opened = list.find((v) => v.id === open);

  return (
    <AppShell
      bar={false}
      workspaceId={workspaceId}
      botId={botId}
      inspector={
        opened ? (
          <VersionPanel
            key={opened.id}
            workspaceId={workspaceId}
            botId={botId}
            version={opened}
            onClose={() => setOpen(undefined)}
          />
        ) : undefined
      }
    >
      <Page crumbs={crumbs}>
        <PageHeader
          title={t("versions.title")}
          description={t("versions.description")}
          actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
        />
        {versions.error ? (
          <ProblemBanner error={versions.error} />
        ) : !versions.isPending && list.length === 0 ? (
          <div className="wk-dashboard-table">
            <EmptyState title={t("versions.empty.title")} detail={t("versions.empty.detail")} />
          </div>
        ) : (
          <div className="wk-dashboard-table">
            <Table label={t("versions.table")}>
              <THead>
                <tr>
                  <Th>{t("versions.col.version")}</Th>
                  <Th>{t("versions.col.by")}</Th>
                  <Th>{t("versions.col.when")}</Th>
                </tr>
              </THead>
              <tbody>
                {versions.isPending
                  ? [0, 1, 2].map((i) => (
                      <Tr key={i} aria-hidden="true">
                        {[0, 1, 2].map((j) => (
                          <Td key={j}>
                            <Skeleton className="h-3 w-11" />
                          </Td>
                        ))}
                      </Tr>
                    ))
                  : list.map((v) => (
                      <Tr
                        key={v.id}
                        onClick={() => setOpen(v.id)}
                        className={`cursor-pointer ${open === v.id ? "bg-accent-subtle" : ""}`}
                      >
                        <Td>
                          <button
                            type="button"
                            onClick={() => setOpen(v.id)}
                            className="flex min-w-0 flex-col text-start"
                            aria-label={`${t("versions.number", { n: v.number })}: ${v.label}`}
                          >
                            <span className="flex items-center gap-3 text-small text-tertiary tabular-nums">
                              {t("versions.number", { n: v.number })}
                              {v.live ? <Badge tone="success">{t("versions.live")}</Badge> : null}
                            </span>
                            <span dir="auto" className="truncate text-body text-primary">
                              {v.label}
                            </span>
                          </button>
                        </Td>
                        <Td>
                          <span dir="auto">{v.createdBy?.name || t("versions.unknownAuthor")}</span>
                        </Td>
                        <Td>{when.format(new Date(v.createdAt))}</Td>
                      </Tr>
                    ))}
              </tbody>
            </Table>
            {versions.hasNextPage ? (
              <div className="flex justify-center p-5">
                <Button onClick={() => void versions.fetchNextPage()} disabled={versions.isFetchingNextPage}>
                  {versions.isFetchingNextPage ? t("versions.loadingMore") : t("versions.more")}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </Page>
    </AppShell>
  );
}

function dateFormat(locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

type Confirm = "rollback" | "restore";

function VersionPanel({
  workspaceId,
  botId,
  version,
  onClose,
}: {
  workspaceId: string;
  botId: string;
  version: VersionSummary;
  onClose: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const permissions = useWorkspace(workspaceId).data?.permissions ?? [];
  const previous = usePreviousVersion(workspaceId, botId, version.number);
  const detail = useVersion(workspaceId, botId, version.id);
  const before = useVersion(workspaceId, botId, previous.data?.id);
  const [confirm, setConfirm] = useState<Confirm | undefined>(undefined);
  const [done, setDone] = useState<Confirm | undefined>(undefined);
  const when = dateFormat(locale);

  // undefined while loading; null for the first version, which has nothing to compare with.
  const changes: SpecChange[] | null | undefined =
    !detail.data || previous.data === undefined
      ? undefined
      : previous.data === null
        ? null
        : before.data
          ? specChanges(before.data.definition, detail.data.definition)
          : undefined;

  return (
    <SidePanel
      pane="versions-version"
      resizeLabel={t("versions.resize")}
      label={t("versions.panel")}
      title={
        <span className="flex items-center gap-3">
          {t("versions.number", { n: version.number })}
          {version.live ? <Badge tone="success">{t("versions.live")}</Badge> : null}
        </span>
      }
      closeLabel={t("versions.close")}
      onClose={onClose}
    >
      <section className="flex flex-col gap-2">
        <p dir="auto" className="text-body font-semibold text-primary">
          {version.label}
        </p>
        <p className="text-small text-tertiary">
          <span dir="auto">{version.createdBy?.name || t("versions.unknownAuthor")}</span> ·{" "}
          {when.format(new Date(version.createdAt))}
        </p>
        <p dir="auto" className="whitespace-pre-wrap text-body text-secondary">
          {version.notes || t("versions.noNotes")}
        </p>
      </section>

      {done === "rollback" ? (
        <Banner tone="success" title={t("versions.rollback.done", { n: version.number })} />
      ) : null}
      {done === "restore" ? (
        <Banner tone="success" title={t("versions.restore.done", { n: version.number })}>
          <Link to="/w/$workspaceId/b/$botId" params={{ workspaceId, botId }} className="text-accent underline">
            {t("versions.openBuild")}
          </Link>
        </Banner>
      ) : null}

      {version.live ? <p className="text-small text-secondary">{t("versions.isLive")}</p> : null}
      <div className="flex flex-wrap gap-3">
        {!version.live && permissions.includes("bot.publish") ? (
          <Button icon={<ClockCounterClockwise className="size-icon" />} onClick={() => setConfirm("rollback")}>
            {t("versions.rollback")}
          </Button>
        ) : null}
        {permissions.includes("bot.update") ? (
          <Button
            icon={<ArrowCounterClockwise className="size-icon" />}
            onClick={() => setConfirm("restore")}
            disabled={!detail.data}
          >
            {t("versions.restore")}
          </Button>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <h3 className="text-body font-semibold text-primary">{t("versions.changes")}</h3>
        {detail.error ? <ProblemBanner error={detail.error} /> : null}
        {previous.error || before.error ? <ProblemBanner error={previous.error ?? before.error} /> : null}
        {changes === undefined ? (
          <div className="flex flex-col gap-2" aria-hidden="true">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
          </div>
        ) : changes === null ? (
          <p className="text-body text-secondary">{t("versions.firstVersion")}</p>
        ) : changes.length === 0 ? (
          <p className="text-body text-secondary">{t("versions.noChanges")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-hairline">
            {changes.map((c) => (
              <ChangeRow key={`${c.field}:${"item" in c ? c.item : ""}`} change={c} />
            ))}
          </ul>
        )}
      </section>

      {confirm && detail.data ? (
        <ConfirmDialog
          kind={confirm}
          workspaceId={workspaceId}
          botId={botId}
          version={detail.data}
          onClose={() => setConfirm(undefined)}
          onDone={() => {
            setDone(confirm);
            setConfirm(undefined);
          }}
        />
      ) : null}
    </SidePanel>
  );
}

const KIND_TONE = { added: "success", removed: "error", changed: undefined } as const;

function ChangeRow({ change }: { change: SpecChange }) {
  const t = useT();
  const field = t(`versions.field.${change.field}` as MessageKey);
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-body text-primary">
          {field}
          {"item" in change ? (
            <>
              {" · "}
              <span dir="auto" className="break-words">
                {change.item}
              </span>
            </>
          ) : null}
        </span>
        {change.field === "instructions" ? (
          <span className="text-small tabular-nums">
            <span className="sr-only">{t("versions.lines", { added: change.added, removed: change.removed })}</span>
            <span aria-hidden="true" dir="ltr">
              <span className="text-success">+{change.added}</span>{" "}
              <span className="text-error">−{change.removed}</span>
            </span>
          </span>
        ) : null}
      </span>
      <Badge {...(KIND_TONE[change.kind] ? { tone: KIND_TONE[change.kind] } : {})}>
        {t(`versions.kind.${change.kind}`)}
      </Badge>
    </li>
  );
}

function ConfirmDialog({
  kind,
  workspaceId,
  botId,
  version,
  onClose,
  onDone,
}: {
  kind: Confirm;
  workspaceId: string;
  botId: string;
  version: AgentVersion;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const actions = useVersionActions(workspaceId, botId);
  const setPublished = useAgent((s) => s.setPublished);
  const replace = useAgent((s) => s.replace);
  const flush = useAgent((s) => s.flush);
  const mutation = kind === "rollback" ? actions.rollback : actions.restore;
  const n = version.number;

  const run = async () => {
    if (kind === "rollback") {
      await actions.rollback.mutateAsync(version.id);
      setPublished(version.id);
    } else {
      // A pending autosave would land after the restore and undo it; finish it first.
      await flush();
      const restored = await actions.restore.mutateAsync(version.id);
      if (restored.rev !== undefined) replace({ rev: restored.rev, spec: version.definition });
    }
    onDone();
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t(kind === "rollback" ? "versions.rollback.title" : "versions.restore.title", { n })}
      footer={
        <>
          <Button onClick={onClose}>{t("versions.cancel")}</Button>
          <Button variant="primary" disabled={mutation.isPending} onClick={() => void run().catch(() => undefined)}>
            {mutation.isPending
              ? t(kind === "rollback" ? "versions.rollback.working" : "versions.restore.working")
              : t(kind === "rollback" ? "versions.rollback.confirm" : "versions.restore.confirm")}
          </Button>
        </>
      }
    >
      <p className="text-body text-secondary">
        {t(kind === "rollback" ? "versions.rollback.body" : "versions.restore.body", { n })}
      </p>
      {mutation.isError ? <ProblemBanner error={mutation.error} /> : null}
    </Dialog>
  );
}
