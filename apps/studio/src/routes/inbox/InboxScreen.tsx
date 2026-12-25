import { Link } from "@tanstack/react-router";
import type { Handler, InboxCounts, InboxView, ThreadSummary } from "@wakeel/contracts/browser";
import {
  AppPane,
  AppPanes,
  Button,
  EmptyState,
  IconButton,
  Monogram,
  PANES,
  PaneHeader,
  PaneScroll,
  Select,
  Sheet,
  Skeleton,
  useDebounced,
} from "@wakeel/ui";
import {
  Bot,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  TriangleAlert,
  User,
  UserPlus,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { type ThreadSort, useChannels, useInboxEvents, useThreads } from "../../api/inbox";
import { useInboxCounts } from "../../api/inbox-counts";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { usePane } from "../../shell/use-pane";
import { useBelow } from "../../shell/use-phone";
import { ChannelMark } from "./ChannelMark";
import { ContextPanel } from "./ContextPanel";
import { HANDLER_LABEL, KIND_LABEL, VIEWS } from "./model";
import { ThreadPane } from "./ThreadPane";

/**
 * The Inbox (ADR-113 §6, ADR-119 §2): four panes on the workspace app frame. Views on the start
 * side, the list, the open conversation, and the contact on the end side. One event stream keeps it
 * live; each event only says which thread changed, and the lists and the open thread refetch.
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
  const [channelId, setChannelId] = useState<string | undefined>();
  const [sort, setSort] = useState<ThreadSort>("newest");
  const [typed, setTyped] = useState("");
  const search = useDebounced(typed);
  const counts = useInboxCounts(workspaceId);
  const channels = useChannels(workspaceId);
  const list = useThreads(workspaceId, view, search.trim(), channelId, sort);
  const rows = useMemo(() => list.data?.pages.flatMap((p) => p.data) ?? [], [list.data]);
  const noChannels = channels.data?.length === 0;

  const views = usePane("inbox-views", PANES.appViews);
  const listPane = usePane("inbox-list", PANES.appList);
  const context = usePane("inbox-context", PANES.appContext);
  const [viewsFolded, setViewsFolded] = useState(false);
  const [contextFolded, setContextFolded] = useState(false);
  // Under 1440 px a fourth column would leave the conversation 180 px: the same button opens the
  // contact as a panel over the page (ADR-141, ADR-142).
  const narrow = useBelow(1440);
  const [contextSheet, setContextSheet] = useState(false);
  const contextHidden = narrow ? !contextSheet : contextFolded;
  const viewName = t(VIEWS.find((v) => v.id === view)?.key ?? "inbox.view.all");

  if (noChannels) {
    return (
      <AppShell bar={false} workspaceId={workspaceId}>
        <div className="wk-inbox-empty">
          <EmptyState
            title={t("inbox.noChannels.title")}
            detail={t("inbox.noChannels.detail")}
            action={
              <Link to="/w/$workspaceId/settings/integrations" params={{ workspaceId }}>
                <Button variant="primary">{t("inbox.noChannels.action")}</Button>
              </Link>
            }
          />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <h1 className="sr-only">{t("inbox.title")}</h1>
      <AppPanes label={t("inbox.frame")}>
        <AppPane
          id="inbox-views"
          label={t("inbox.views")}
          tone="subtle"
          hideBelow={threadId ? "roomy" : "wide"}
          sized={{
            ...views,
            edge: "inline-end",
            resizeLabel: t("inbox.resize.views"),
            onResize: views.resize,
            onCommit: views.commit,
            collapsed: viewsFolded,
            onCollapse: () => setViewsFolded(true),
            strip: (
              <IconButton label={t("inbox.openViews")} onClick={() => setViewsFolded(false)}>
                <PanelLeftOpen className="wk-flip-rtl" />
              </IconButton>
            ),
          }}
        >
          <PaneHeader title={t("inbox.title")} />
          <PaneScroll label={t("inbox.views")}>
            <nav className="wk-views" aria-label={t("inbox.views")}>
              <ul className="wk-views__list">
                {VIEWS.map((v) => (
                  <li key={v.id}>
                    <ViewRow
                      label={t(v.key)}
                      count={v.count ? counts.data?.[v.count] : undefined}
                      urgent={isUrgent(v.count)}
                      active={view === v.id}
                      onSelect={() => setView(v.id)}
                    />
                  </li>
                ))}
              </ul>
              {channels.data && channels.data.length > 0 ? (
                <>
                  <h3 className="wk-views__heading">{t("inbox.channelsFilter")}</h3>
                  <ul className="wk-views__list">
                    <li>
                      <ViewRow
                        label={t("inbox.allChannels")}
                        active={channelId === undefined}
                        onSelect={() => setChannelId(undefined)}
                      />
                    </li>
                    {channels.data.map((c) => (
                      <li key={c.id}>
                        <ViewRow
                          label={c.name}
                          hint={t(KIND_LABEL[c.kind])}
                          mark={<ChannelMark kind={c.kind} size="sm" />}
                          active={channelId === c.id}
                          onSelect={() => setChannelId(c.id)}
                        />
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </nav>
          </PaneScroll>
        </AppPane>

        <AppPane
          id="inbox-list"
          label={t("inbox.list")}
          hideBelow={threadId ? "medium" : undefined}
          sized={{
            ...listPane,
            edge: "inline-end",
            resizeLabel: t("inbox.resize.list"),
            onResize: listPane.resize,
            onCommit: listPane.commit,
          }}
        >
          <PaneHeader
            title={
              <span className="wk-list-title" data-narrow={threadId ? "roomy" : "wide"}>
                <span className="wk-list-title__name">{viewName}</span>
                <Select
                  className="wk-list-title__views"
                  aria-label={t("inbox.views")}
                  value={view}
                  onChange={(e) => setView(e.target.value as InboxView)}
                >
                  {VIEWS.map((v) => (
                    <option key={v.id} value={v.id}>
                      {t(v.key)}
                    </option>
                  ))}
                </Select>
              </span>
            }
            actions={
              <Select
                aria-label={t("inbox.sort.label")}
                value={sort}
                onChange={(e) => setSort(e.target.value as ThreadSort)}
              >
                <option value="newest">{t("inbox.sort.newest")}</option>
                <option value="waiting_longest">{t("inbox.sort.waiting")}</option>
              </Select>
            }
          />
          <div className="wk-inbox-search">
            <Search className="wk-inbox-search__icon" aria-hidden="true" />
            <input
              type="search"
              className="wk-inbox-search__input"
              aria-label={t("inbox.search")}
              placeholder={t("inbox.searchPlaceholder")}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              dir="auto"
            />
          </div>
          <PaneScroll label={t("inbox.list")}>
            {list.isError ? (
              <div className="p-7">
                <ProblemBanner error={list.error} />
              </div>
            ) : list.isPending ? (
              <div className="flex flex-col gap-6 p-7" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map((i) => (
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
          </PaneScroll>
        </AppPane>

        <AppPane id="inbox-thread" label={t("inbox.thread")}>
          {threadId ? (
            <ThreadPane
              key={threadId}
              workspaceId={workspaceId}
              threadId={threadId}
              onBack={() => onOpen(undefined)}
              tools={
                <IconButton
                  label={t(contextHidden ? "inbox.openContext" : "inbox.closeContext")}
                  onClick={() => (narrow ? setContextSheet(true) : setContextFolded((f) => !f))}
                >
                  {contextHidden ? (
                    <PanelRightOpen className="wk-flip-rtl" />
                  ) : (
                    <PanelRightClose className="wk-flip-rtl" />
                  )}
                </IconButton>
              }
            />
          ) : (
            <Overview counts={counts.data} loading={counts.isPending} onPick={setView} />
          )}
        </AppPane>

        {threadId && !contextFolded && !narrow ? (
          <AppPane
            id="inbox-context"
            label={t("inbox.context.title")}
            sized={{
              ...context,
              edge: "inline-start",
              resizeLabel: t("inbox.resize.context"),
              onResize: context.resize,
              onCommit: context.commit,
              onCollapse: () => setContextFolded(true),
            }}
          >
            <ContextPanel key={`ctx-${threadId}`} workspaceId={workspaceId} threadId={threadId} />
          </AppPane>
        ) : null}
      </AppPanes>
      {threadId ? (
        <Sheet open={narrow && contextSheet} onOpenChange={setContextSheet} title={t("inbox.context.title")}>
          <ContextPanel key={`ctx-${threadId}`} workspaceId={workspaceId} threadId={threadId} />
        </Sheet>
      ) : null}
    </AppShell>
  );
}

/** Views that hold work waiting for someone: their count is set in the primary ink, not grey. */
function isUrgent(count: keyof InboxCounts | undefined): boolean {
  return count === "mine" || count === "unassigned" || count === "failedSends";
}

function ViewRow({
  label,
  hint,
  mark,
  count,
  urgent = false,
  active,
  onSelect,
}: {
  label: string;
  hint?: string;
  mark?: ReactNode;
  count?: number | undefined;
  urgent?: boolean;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className="wk-views__row"
      aria-current={active ? "true" : undefined}
      data-active={active}
      onClick={onSelect}
    >
      {mark}
      <span className="wk-views__label" dir="auto" title={hint}>
        {label}
      </span>
      {count ? (
        <span className="wk-views__count" data-urgent={urgent ? "true" : undefined}>
          {count}
        </span>
      ) : null}
    </button>
  );
}

/** When no conversation is open, the thread pane shows the work waiting instead of a blank page. */
function Overview({
  counts,
  loading,
  onPick,
}: {
  counts: InboxCounts | undefined;
  loading: boolean;
  onPick: (view: InboxView) => void;
}) {
  const t = useT();
  const tiles: { view: InboxView; count: keyof InboxCounts; label: MessageKey; icon: ReactNode; tone: string }[] = [
    { view: "mine", count: "mine", label: "inbox.pick.mine", icon: <User />, tone: "info" },
    { view: "unassigned", count: "unassigned", label: "inbox.pick.unassigned", icon: <UserPlus />, tone: "highlight" },
    { view: "ai", count: "ai", label: "inbox.pick.ai", icon: <Bot />, tone: "accent" },
    { view: "failed_sends", count: "failedSends", label: "inbox.pick.failed", icon: <TriangleAlert />, tone: "ink" },
  ];
  return (
    <div className="wk-inbox-overview">
      <div className="wk-inbox-overview__head">
        <h2 className="text-heading text-primary">{t("inbox.pick.title")}</h2>
        <p className="text-body text-secondary">{t("inbox.pick.detail")}</p>
      </div>
      <ul className="wk-inbox-overview__grid">
        {tiles.map((tile) => (
          <li key={tile.view}>
            <button
              type="button"
              className={`wk-stat wk-stat--${tile.tone} wk-inbox-overview__tile`}
              onClick={() => onPick(tile.view)}
              aria-busy={loading}
            >
              <span className={`wk-type-tile wk-type-tile--${tile.tone} wk-type-tile--lg`} aria-hidden="true">
                {tile.icon}
              </span>
              <span className="wk-stat__text">
                <span className="wk-stat__value">{loading ? "–" : (counts?.[tile.count] ?? 0)}</span>
                <span className="wk-stat__caption">{t(tile.label)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const HANDLER_TONE: Record<Handler, string> = { ai: "ai", member: "person", unassigned: "waiting" };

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
      data-unread={unread ? "true" : undefined}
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
            <span className={`shrink-0 text-micro ${unread ? "font-semibold text-primary" : "text-tertiary"}`}>
              {when.format(new Date(row.lastMessageAt))}
            </span>
          ) : null}
        </span>
        <span className="flex items-center justify-between gap-4">
          <span dir="auto" className={`truncate text-small ${unread ? "text-primary" : "text-secondary"}`}>
            {row.preview ?? ""}
          </span>
          {unread ? <span className="wk-thread-row__unread">{row.unread}</span> : null}
        </span>
        <span className="flex flex-wrap items-center gap-4">
          <span className="wk-handler" data-handler={HANDLER_TONE[row.handler]}>
            {t(HANDLER_LABEL[row.handler])}
          </span>
          {row.hasFailedSend ? <span className="text-micro text-error">{t("inbox.view.failed")}</span> : null}
        </span>
      </span>
    </button>
  );
}
