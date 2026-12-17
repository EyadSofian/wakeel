import { Link } from "@tanstack/react-router";
import type { InboxView, ThreadSummary } from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  HeaderSearch,
  Monogram,
  Select,
  Skeleton,
  tabClasses,
  useDebounced,
} from "@wakeel/ui";
import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useChannels, useInboxCounts, useInboxEvents, useThreads } from "../../api/inbox";
import { useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ChannelMark } from "./ChannelMark";
import { ContextPanel } from "./ContextPanel";
import { HANDLER_LABEL, VIEWS } from "./model";
import { ThreadPane } from "./ThreadPane";

/**
 * The Inbox (ADR-113 §6): the views on one side, the conversation on the other. One event stream
 * keeps it live; each event only says which thread changed, and the lists and the open thread
 * refetch. Below the medium width the list and the thread take turns, with a way back.
 */
export function InboxScreen({
  workspaceId,
  threadId,
  onOpen,
}: {
  workspaceId: string;
  threadId: string | undefined;
  onOpen: (threadId: string | undefined) => void;
}) {
  const t = useT();
  useInboxEvents(workspaceId);
  const [view, setView] = useState<InboxView>("mine");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed);
  const counts = useInboxCounts(workspaceId);
  const channels = useChannels(workspaceId);
  const list = useThreads(workspaceId, view, search.trim());
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.data) ?? [], [list.data]);
  const noChannels = channels.data?.length === 0;

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("inbox.title")}
          description={t("inbox.description")}
          actions={
            <HeaderSearch
              label={t("inbox.search")}
              placeholder={t("inbox.searchPlaceholder")}
              value={typed}
              onChange={setTyped}
              icon={<Search />}
            />
          }
        />
        {noChannels ? (
          <Card label={t("inbox.title")}>
            <EmptyState
              title={t("inbox.noChannels.title")}
              detail={t("inbox.noChannels.detail")}
              action={
                <Link to="/w/$workspaceId/channels" params={{ workspaceId }}>
                  <Button variant="primary">{t("inbox.noChannels.action")}</Button>
                </Link>
              }
            />
          </Card>
        ) : (
          <div className="wk-inbox-wrap">
            <div className="wk-inbox" data-open={threadId ? "true" : "false"}>
              <section className="wk-panel-card wk-inbox__list" aria-label={t("inbox.list")}>
                <div className="wk-inbox__filter">
                  <Select
                    aria-label={t("inbox.views")}
                    value={view}
                    onChange={(e) => setView(e.target.value as InboxView)}
                  >
                    {VIEWS.map((v) => {
                      const n = v.count ? counts.data?.[v.count] : undefined;
                      return (
                        <option key={v.id} value={v.id}>
                          {t(v.key)}
                          {n ? ` (${n})` : ""}
                        </option>
                      );
                    })}
                  </Select>
                </div>
                <div className="wk-inbox__scroll">
                  {list.isError ? (
                    <div className="p-7">
                      <ProblemBanner error={list.error} />
                    </div>
                  ) : list.isPending ? (
                    <div className="flex flex-col gap-6 p-7" aria-hidden="true">
                      {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} className="h-9 w-full" />
                      ))}
                    </div>
                  ) : rows.length === 0 ? (
                    <EmptyState
                      title={t(search ? "inbox.empty.filteredTitle" : "inbox.empty.title")}
                      detail={t(search ? "inbox.empty.filteredDetail" : "inbox.empty.detail")}
                    />
                  ) : (
                    <ul className="m-0 list-none p-0">
                      {rows.map((r) => (
                        <li key={r.id}>
                          <ThreadRow row={r} active={r.id === threadId} onOpen={() => onOpen(r.id)} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {list.hasNextPage ? (
                    <div className="p-7">
                      <Button onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                        {t("inbox.loadMore")}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </section>
              <section className="wk-inbox__thread">
                {threadId ? (
                  <ThreadPane
                    key={threadId}
                    workspaceId={workspaceId}
                    threadId={threadId}
                    onBack={() => onOpen(undefined)}
                  />
                ) : (
                  <EmptyState title={t("inbox.pick.title")} detail={t("inbox.pick.detail")} />
                )}
              </section>
              {threadId ? <ContextPanel key={`ctx-${threadId}`} workspaceId={workspaceId} threadId={threadId} /> : null}
            </div>
          </div>
        )}
      </Page>
    </AppShell>
  );
}

function ThreadRow({ row, active, onOpen }: { row: ThreadSummary; active: boolean; onOpen: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const when = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), [locale]);
  const unread = row.unread > 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? "true" : undefined}
      className="wk-thread-row"
      data-active={active}
    >
      <span className="wk-thread-row__avatar">
        <Monogram name={row.displayName} shape="round" />
        <span className="wk-thread-row__channel">
          <ChannelMark kind={row.channelKind} size="sm" />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-baseline justify-between gap-4">
          <span dir="auto" className={`truncate text-body ${unread ? "font-semibold" : ""} text-primary`}>
            {row.displayName}
          </span>
          {row.lastMessageAt ? (
            <span className="shrink-0 text-micro text-tertiary">{when.format(new Date(row.lastMessageAt))}</span>
          ) : null}
        </span>
        <span className="flex items-center justify-between gap-4">
          <span dir="auto" className={`truncate text-small ${unread ? "text-primary" : "text-secondary"}`}>
            {row.preview ?? ""}
          </span>
          {unread ? <Badge tone="info">{row.unread}</Badge> : null}
        </span>
        <span className="flex flex-wrap items-center gap-4 text-micro text-tertiary">
          <span>{t(HANDLER_LABEL[row.handler])}</span>
          {row.hasFailedSend ? <span className="text-error">{t("inbox.view.failed")}</span> : null}
        </span>
      </span>
    </button>
  );
}
