import { Link } from "@tanstack/react-router";
import type { InboxView, ThreadSummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, HeaderSearch, Monogram, Skeleton, useDebounced } from "@wakeel/ui";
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
        <PageHeader title={t("inbox.title")} description={t("inbox.description")} />
        {noChannels ? (
          <div className="wk-dashboard-table">
            <EmptyState
              title={t("inbox.noChannels.title")}
              detail={t("inbox.noChannels.detail")}
              action={
                <Link to="/w/$workspaceId/channels" params={{ workspaceId }}>
                  <Button variant="primary">{t("inbox.noChannels.action")}</Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="wk-inbox-wrap">
            <div className="wk-inbox" data-open={threadId ? "true" : "false"}>
              <section className="wk-inbox__list" aria-label={t("inbox.list")}>
                <HeaderSearch
                  label={t("inbox.search")}
                  placeholder={t("inbox.searchPlaceholder")}
                  value={typed}
                  onChange={setTyped}
                  icon={<Search />}
                />
                <fieldset className="m-0 flex flex-wrap gap-2 border-0 p-0" aria-label={t("inbox.views")}>
                  {VIEWS.map((v) => {
                    const n = v.count ? counts.data?.[v.count] : undefined;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        aria-pressed={view === v.id}
                        className={`rounded-full border border-hairline px-3 py-1 text-small ${view === v.id ? "bg-accent-subtle text-accent-text" : "bg-surface text-secondary"}`}
                        onClick={() => setView(v.id)}
                      >
                        {t(v.key)}
                        {n ? ` ${n}` : ""}
                      </button>
                    );
                  })}
                </fieldset>
                {list.isError ? (
                  <ProblemBanner error={list.error} />
                ) : list.isPending ? (
                  <div className="flex flex-col gap-2" aria-hidden="true">
                    {[0, 1, 2, 3].map((i) => (
                      <Skeleton key={i} className="h-5 w-full" />
                    ))}
                  </div>
                ) : rows.length === 0 ? (
                  <EmptyState
                    title={t(search ? "inbox.empty.filteredTitle" : "inbox.empty.title")}
                    detail={t(search ? "inbox.empty.filteredDetail" : "inbox.empty.detail")}
                  />
                ) : (
                  <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-lg border border-hairline bg-surface p-0">
                    {rows.map((r) => (
                      <li key={r.id}>
                        <ThreadRow row={r} active={r.id === threadId} onOpen={() => onOpen(r.id)} />
                      </li>
                    ))}
                  </ul>
                )}
                {list.hasNextPage ? (
                  <Button onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                    {t("inbox.loadMore")}
                  </Button>
                ) : null}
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
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-body ${unread ? "font-semibold" : ""} text-primary`}>
            <bdi dir="auto">{row.displayName}</bdi>
          </span>
          {row.lastMessageAt ? (
            <span className="shrink-0 text-micro text-tertiary">{when.format(new Date(row.lastMessageAt))}</span>
          ) : null}
        </span>
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate text-small ${unread ? "text-primary" : "text-secondary"}`}>
            <bdi dir="auto">{row.preview ?? ""}</bdi>
          </span>
          {unread ? <Badge tone="info">{row.unread}</Badge> : null}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-micro text-tertiary">
          <span>{t(HANDLER_LABEL[row.handler])}</span>
          {row.hasFailedSend ? <span className="text-error">{t("inbox.view.failed")}</span> : null}
        </span>
      </span>
    </button>
  );
}
