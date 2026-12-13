import {
  ArrowsDownUp,
  BookOpenText,
  ChatsCircle,
  ClockCounterClockwise,
  DotsThree,
  Gauge,
  ListBullets,
  MagnifyingGlass,
  PencilSimple,
  Play,
  PlugsConnected,
  Plus,
  Pulse,
  Robot,
  SquaresFour,
  Trash,
  UserPlus,
  WarningCircle,
} from "@phosphor-icons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { AgentActivity, AuditEntryResponse } from "@wakeel/contracts/browser";
import {
  ADD_CARD,
  AddCardBody,
  Badge,
  Card,
  DashboardHeader,
  DashboardPage,
  DateChip,
  dayPart,
  EmptyState,
  FeatureCard,
  FloatingSwitcher,
  formatBytes,
  formatStat,
  HeaderSearch,
  LineChart,
  Monogram,
  ProgressRow,
  SEGMENT_ITEM,
  SegmentedActions,
  Skeleton,
  StatCard,
  stagger,
  Table,
  Td,
  THead,
  Th,
  Tr,
  WidgetGrid,
} from "@wakeel/ui";
import { type CSSProperties, useMemo, useState, useSyncExternalStore } from "react";
import { ApiError } from "../api/client";
import { useMembers, usePublicPlans, useQuota, useSession, useWorkspace } from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { ProblemBanner } from "../shell/ProblemBanner";
import { ArchiveAgentDialog, ArchivedAgents } from "./ArchiveAgent";
import { type AgentListItem, useAgentActivity, useAgents, useArchivedAgents, useRecentActivity } from "./api";
import { AgentAvatar } from "./appearance";
import {
  activityFor,
  ago,
  changeLabel,
  describeActivity,
  firstName,
  planSummary,
  sparkPaths,
  type WeekStat,
  weekStat,
  workspaceDays,
  workspaceTotals,
} from "./home-model";
import { SubscriptionNotice } from "./SubscriptionNotice";

/**
 * Workspace home (ADR-092 §6, after ADR-079 §3 and ADR-080): the workspace dashboard. A greeting,
 * this week's numbers (messages, errors, live agents) with the change from the week before, the
 * daily messages chart, the plan and its usage, every agent in a table, and recent activity. The
 * floating switcher turns the page into the agents as cards, or the archive (ADR-090). Every number
 * comes from the api; nothing is drawn that the api did not return.
 */

type Shelf = "overview" | "agents" | "archived";

/** A remembered choice in localStorage, shared by every component that reads it. */
function useStoredChoice<V extends string>(key: string, values: readonly V[], fallback: V): [V, (v: V) => void] {
  const listeners = useMemo(() => storedListeners(key), [key]);
  const value = useSyncExternalStore(
    (n) => {
      listeners.add(n);
      return () => listeners.delete(n);
    },
    () => {
      try {
        const v = localStorage.getItem(key);
        return values.find((x) => x === v) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  return [
    value,
    (v) => {
      try {
        localStorage.setItem(key, v);
      } catch {
        // The choice still applies for this page.
      }
      for (const n of listeners) n();
    },
  ];
}
const LISTENERS = new Map<string, Set<() => void>>();
function storedListeners(key: string): Set<() => void> {
  let set = LISTENERS.get(key);
  if (!set) {
    set = new Set();
    LISTENERS.set(key, set);
  }
  return set;
}

function Sparkline({ values, tone, label }: { values: number[]; tone: "accent" | "error"; label: string }) {
  const { line, area } = sparkPaths(values);
  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className={`h-spark w-full ${tone === "accent" ? "text-accent" : "text-error"}`}
    >
      <path d={area} fill="currentColor" fillOpacity="0.12" />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        vectorEffect="non-scaling-stroke"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Stat({
  total,
  spark,
  stat,
  tone,
}: {
  /** The week's total with its noun: "12 Messages". */
  total: MessageKey;
  /** The sparkline, for screen readers. */
  spark: MessageKey;
  stat: WeekStat;
  tone: "accent" | "error";
}) {
  const { t, locale } = useLocale();
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-content font-semibold tabular-nums text-primary">{t(total, { count: stat.total })}</span>
        <span className="text-small text-tertiary">{changeLabel(stat, t, locale)}</span>
      </div>
      <Sparkline values={stat.series} tone={tone} label={t(spark)} />
    </div>
  );
}

const iconButton =
  "flex size-control items-center justify-center rounded-md text-secondary transition-colors hover:bg-subtle hover:text-primary";

function AgentCard({
  agent,
  workspaceId,
  activity,
  order,
  canManage,
}: {
  agent: AgentListItem;
  workspaceId: string;
  activity: AgentActivity | undefined;
  /** Place in the cards' arrival (ADR-086); the stylesheet turns it into a delay. */
  order: number;
  /** `bot.delete`: may archive (ADR-090). */
  canManage: boolean;
}) {
  const navigate = useNavigate();
  const { t, locale } = useLocale();
  const [archiving, setArchiving] = useState(false);
  const data = activityFor(activity, agent.botId);
  const params = { workspaceId, botId: agent.botId };
  return (
    <article className="wk-agent-card wk-build-in group" style={{ "--wk-order": order } as CSSProperties}>
      <div className="flex items-start gap-5">
        <Link to="/w/$workspaceId/b/$botId" params={params} className="flex min-w-0 flex-1 items-start gap-5">
          <AgentAvatar appearance={agent.appearance} botId={agent.botId} />
          <span className="flex min-w-0 flex-col gap-1">
            <span dir="auto" className="truncate text-title font-semibold text-primary group-hover:text-accent-text">
              {agent.name}
            </span>
            <span className="flex items-center gap-3 text-small text-tertiary">
              {agent.publishedVersionId ? (
                <Badge tone="success">{t("agentsHome.status.live")}</Badge>
              ) : (
                <Badge>{t("agentsHome.status.draft")}</Badge>
              )}
              <span dir="auto">{t("agentsHome.edited", { when: ago(agent.updatedAt, locale) })}</span>
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/w/$workspaceId/b/$botId/test"
            params={params}
            className={iconButton}
            aria-label={t("agentsHome.testAgent", { name: agent.name })}
            title={t("agentsHome.test")}
          >
            <Play className="size-icon-lg" />
          </Link>
          <Link
            to="/w/$workspaceId/b/$botId"
            params={params}
            className={iconButton}
            aria-label={t("agentsHome.editAgent", { name: agent.name })}
            title={t("agentsHome.edit")}
          >
            <PencilSimple className="size-icon-lg" />
          </Link>
          <Menu
            label={t("agentsHome.moreFor", { name: agent.name })}
            align="end"
            triggerClassName={iconButton}
            trigger={<DotsThree className="size-icon-lg" weight="bold" />}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<Pulse />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/runs", params });
                  }}
                >
                  {t("agentsHome.menu.runs")}
                </MenuItem>
                <MenuItem
                  icon={<BookOpenText />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params });
                  }}
                >
                  {t("agentsHome.menu.knowledge")}
                </MenuItem>
                <MenuItem
                  icon={<PlugsConnected />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/connections", params });
                  }}
                >
                  {t("agentsHome.menu.connections")}
                </MenuItem>
                {canManage ? (
                  <>
                    <hr className="my-2 border-hairline" />
                    <MenuItem
                      icon={<Trash />}
                      tone="danger"
                      onSelect={() => {
                        close();
                        setArchiving(true);
                      }}
                    >
                      {t("agentsHome.menu.archive")}
                    </MenuItem>
                  </>
                ) : null}
              </>
            )}
          </Menu>
        </div>
      </div>
      {archiving ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={agent}
          live={agent.publishedVersionId !== null}
          onClose={() => setArchiving(false)}
        />
      ) : null}
      {agent.summary ? (
        <p dir="auto" className="line-clamp-2 text-body text-secondary">
          {agent.summary}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-8 border-t border-hairline pt-6">
        <Stat
          total="agentsHome.card.messages"
          spark="agentsHome.card.messagesSpark"
          stat={weekStat(data?.messages)}
          tone="accent"
        />
        <Stat
          total="agentsHome.card.errors"
          spark="agentsHome.card.errorsSpark"
          stat={weekStat(data?.errors)}
          tone="error"
        />
      </div>
    </article>
  );
}

function CardSkeleton() {
  return (
    <div className="wk-agent-card" aria-hidden="true">
      <div className="flex items-center gap-5">
        <Skeleton className="size-tile-lg rounded-lg" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-4 w-11" />
          <Skeleton className="h-3 w-10" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-8 border-t border-hairline pt-6">
        <Skeleton className="h-spark w-full" />
        <Skeleton className="h-spark w-full" />
      </div>
    </div>
  );
}

function ActivityCard({ workspaceId, agents }: { workspaceId: string; agents: AgentListItem[] }) {
  const { t, locale } = useLocale();
  const activity = useRecentActivity(workspaceId);
  const members = useMembers(workspaceId);
  const refused = activity.error instanceof ApiError && activity.error.problem.status === 403;
  const nameOf = (entry: AuditEntryResponse) =>
    members.data?.find((m) => m.userId === entry.actor.id)?.name ??
    (entry.actor.type === "api_key"
      ? t("agentsHome.activity.apiKey")
      : entry.actor.type === "system"
        ? BRAND.name
        : t("agentsHome.activity.someone"));
  const names = { agent: (id: string) => agents.find((a) => a.botId === id)?.name };
  return (
    <Card title={t("agentsHome.activity.title")} icon={<ClockCounterClockwise />} busy={activity.isPending}>
      {refused ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.refused")}</p>
      ) : activity.isPending ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="size-tile rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3 w-10" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : activity.isError ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.failed")}</p>
      ) : (activity.data ?? []).length === 0 ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.empty")}</p>
      ) : (
        <ol className="flex flex-col gap-6">
          {(activity.data ?? []).slice(0, 6).map((entry) => {
            const who = nameOf(entry);
            return (
              <li key={entry.id} className="flex gap-4">
                <Monogram name={who} shape="round" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p dir="auto" className="text-body text-primary">
                    <span className="font-medium">{who}</span> {describeActivity(entry, names, t)}
                  </p>
                  <span dir="auto" className="text-small text-tertiary">
                    {ago(entry.at, locale)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

/** Plan usage from the quota endpoint (ADR-085): what is used against what the plan allows. */
function PlanCards({ workspaceId }: { workspaceId: string }) {
  const { t, locale } = useLocale();
  const quota = useQuota(workspaceId);
  const plans = usePublicPlans();
  const plan = planSummary(quota.data, plans.data, t);
  const missing = quota.error instanceof ApiError && [403, 404].includes(quota.error.problem.status);
  if (missing) return null;
  const limits = quota.data?.limits;
  const used = quota.data?.used;
  const stat = (n: number) => formatStat(n, locale);
  const describe = (u: string, l: string | null) =>
    l === null ? t("agentsHome.usage.noLimit", { used: u }) : t("agentsHome.usage.of", { used: u, limit: l });
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <FeatureCard
        loading={quota.isPending}
        title={plan?.title ?? ""}
        detail={plan?.detail ?? (quota.isError ? t("agentsHome.plan.failed") : "")}
        chips={plan?.chips ?? []}
      />
      <Card title={t("agentsHome.usage.title")} icon={<Gauge />} busy={quota.isPending}>
        {quota.isPending ? (
          <div className="flex flex-col gap-6" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : !used ? (
          <p className="text-body text-tertiary">{t("agentsHome.usage.failed")}</p>
        ) : (
          <>
            <ProgressRow
              label={t("agentsHome.usage.turns")}
              used={used.turnsPerMonth}
              limit={limits?.turnsPerMonth ?? null}
              format={stat}
              describe={describe}
            />
            <ProgressRow
              label={t("agentsHome.usage.agents")}
              used={used.agents}
              limit={limits ? limits.agents : null}
              format={stat}
              describe={describe}
            />
            <ProgressRow
              label={t("agentsHome.usage.members")}
              used={used.members}
              limit={limits?.members ?? null}
              format={stat}
              describe={describe}
            />
            <ProgressRow
              label={t("agentsHome.usage.storage")}
              used={used.storageBytes}
              limit={limits?.storageBytes ?? null}
              format={(n) => formatBytes(n, locale)}
              describe={describe}
            />
          </>
        )}
      </Card>
    </div>
  );
}

function AgentRowActions({
  agent,
  workspaceId,
  canManage,
}: {
  agent: AgentListItem;
  workspaceId: string;
  canManage: boolean;
}) {
  const navigate = useNavigate();
  const t = useT();
  const [archiving, setArchiving] = useState(false);
  const params = { workspaceId, botId: agent.botId };
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        to="/w/$workspaceId/b/$botId/test"
        params={params}
        className={iconButton}
        aria-label={t("agentsHome.testAgent", { name: agent.name })}
        title={t("agentsHome.test")}
      >
        <Play className="size-icon" />
      </Link>
      <Menu
        label={t("agentsHome.moreFor", { name: agent.name })}
        align="end"
        triggerClassName={iconButton}
        trigger={<DotsThree className="size-icon-lg" weight="bold" />}
      >
        {(close) => (
          <>
            <MenuItem
              icon={<PencilSimple />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId/b/$botId", params });
              }}
            >
              {t("agentsHome.edit")}
            </MenuItem>
            <MenuItem
              icon={<Pulse />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId/b/$botId/runs", params });
              }}
            >
              {t("agentsHome.menu.conversations")}
            </MenuItem>
            {canManage ? (
              <>
                <hr className="my-2 border-hairline" />
                <MenuItem
                  icon={<Trash />}
                  tone="danger"
                  onSelect={() => {
                    close();
                    setArchiving(true);
                  }}
                >
                  {t("agentsHome.menu.archive")}
                </MenuItem>
              </>
            ) : null}
          </>
        )}
      </Menu>
      {archiving ? (
        <ArchiveAgentDialog
          workspaceId={workspaceId}
          agent={agent}
          live={agent.publishedVersionId !== null}
          onClose={() => setArchiving(false)}
        />
      ) : null}
    </div>
  );
}

function AgentsTable({
  list,
  workspaceId,
  activity,
  canManage,
}: {
  list: AgentListItem[];
  workspaceId: string;
  activity: AgentActivity | undefined;
  canManage: boolean;
}) {
  const { t, locale, formatNumber } = useLocale();
  return (
    <Table label={t("agentsHome.table.label")}>
      <THead>
        <tr>
          <Th>{t("agentsHome.table.agent")}</Th>
          <Th>{t("agentsHome.table.status")}</Th>
          <Th className="text-end">
            {t("agentsHome.table.messages")}
            <span className="sr-only">{t("agentsHome.table.lastWeek")}</span>
          </Th>
          <Th className="text-end">
            {t("agentsHome.table.errors")}
            <span className="sr-only">{t("agentsHome.table.lastWeek")}</span>
          </Th>
          <Th>
            <span className="sr-only">{t("agentsHome.table.actions")}</span>
          </Th>
        </tr>
      </THead>
      <tbody>
        {list.map((a) => {
          const data = activityFor(activity, a.botId);
          return (
            <Tr key={a.botId}>
              <Td>
                <Link
                  to="/w/$workspaceId/b/$botId"
                  params={{ workspaceId, botId: a.botId }}
                  className="flex min-w-0 items-center gap-5"
                >
                  <AgentAvatar appearance={a.appearance} botId={a.botId} />
                  <span className="flex min-w-0 flex-col">
                    <span dir="auto" className="truncate text-body font-medium text-primary">
                      {a.name}
                    </span>
                    <span dir="auto" className="truncate text-small text-tertiary">
                      {t("agentsHome.edited", { when: ago(a.updatedAt, locale) })}
                    </span>
                  </span>
                </Link>
              </Td>
              <Td>
                {a.publishedVersionId ? (
                  <Badge tone="success">{t("agentsHome.status.live")}</Badge>
                ) : (
                  <Badge>{t("agentsHome.status.draft")}</Badge>
                )}
              </Td>
              <Td className="text-end tabular-nums">{formatNumber(weekStat(data?.messages).total)}</Td>
              <Td className="text-end tabular-nums">{formatNumber(weekStat(data?.errors).total)}</Td>
              <Td>
                <AgentRowActions agent={a} workspaceId={workspaceId} canManage={canManage} />
              </Td>
            </Tr>
          );
        })}
      </tbody>
    </Table>
  );
}

function TableSkeleton() {
  return (
    <div className="flex flex-col gap-5 px-8 pb-8" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-5">
          <Skeleton className="size-tile-lg rounded-lg" />
          <Skeleton className="h-4 w-full" />
        </div>
      ))}
    </div>
  );
}

const SHELVES = ["overview", "agents", "archived"] as const;

const GREETING = {
  morning: ["agentsHome.greeting.morning", "agentsHome.greeting.morningNamed"],
  afternoon: ["agentsHome.greeting.afternoon", "agentsHome.greeting.afternoonNamed"],
  evening: ["agentsHome.greeting.evening", "agentsHome.greeting.eveningNamed"],
} as const satisfies Record<ReturnType<typeof dayPart>, readonly [MessageKey, MessageKey]>;

export function AgentsHome({ workspaceId }: { workspaceId: string }) {
  const { t, locale, formatNumber } = useLocale();
  const workspace = useWorkspace(workspaceId);
  const session = useSession();
  const agents = useAgents(workspaceId);
  const activity = useAgentActivity(workspaceId);
  const [view, setView] = useStoredChoice("wakeel-studio-home-view", ["grid", "list"] as const, "grid");
  const [shelf, setShelf] = useStoredChoice<Shelf>("wakeel-studio-home-shelf", SHELVES, "overview");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"updated" | "name">("updated");
  const canCreate = workspace.data?.permissions.includes("bot.create") ?? false;
  const canManage = workspace.data?.permissions.includes("bot.delete") ?? false;
  const canInvite = workspace.data?.permissions.includes("member.invite") ?? false;
  const archivedCount = useArchivedAgents(workspaceId).data?.length ?? 0;
  // Shared with the plan cards below through the query cache: one request.
  const quota = useQuota(workspaceId);
  const error = workspace.error ?? agents.error;
  const loading = workspace.isPending || agents.isPending;
  const all = agents.data ?? [];
  const live = all.filter((a) => a.publishedVersionId !== null).length;
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const found = q
      ? (agents.data ?? []).filter((a) => `${a.name} ${a.summary}`.toLowerCase().includes(q))
      : [...(agents.data ?? [])];
    return found.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name) : Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  }, [agents.data, query, sort]);
  const messages = weekStat(workspaceTotals(activity.data, "messages"));
  const errors = weekStat(workspaceTotals(activity.data, "errors"));
  const days = workspaceDays(activity.data, locale);
  const now = new Date();
  const name = firstName(session.data?.user.name);
  const [plainGreeting, namedGreeting] = GREETING[dayPart(now.getHours())];
  const greeting = name ? t(namedGreeting, { name }) : t(plainGreeting);
  const statsLoading = loading || activity.isPending;
  const newAgent = (
    <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={ADD_CARD}>
      <AddCardBody
        icon={<Plus weight="bold" />}
        title={t("agentsHome.newAgent")}
        detail={t("agentsHome.newAgent.detail")}
      />
    </Link>
  );

  const searchAndSort = (
    <>
      <button
        type="button"
        onClick={() => setSort(sort === "updated" ? "name" : "updated")}
        className="wk-tool-button"
        title={t(sort === "updated" ? "agentsHome.sort.byEdited" : "agentsHome.sort.byName")}
      >
        <ArrowsDownUp className="size-icon" />
        <span>{t(sort === "updated" ? "agentsHome.sort.edited" : "agentsHome.sort.name")}</span>
      </button>
    </>
  );

  return (
    <AppShell
      bar={false}
      workspaceId={workspaceId}
      active="Agents"
      dock={
        <FloatingSwitcher
          label={t("agentsHome.shelf.label")}
          title={t("agentsHome.shelf.title")}
          value={shelf}
          onChange={setShelf}
          options={[
            { value: "overview", label: t("agentsHome.shelf.overview") },
            { value: "agents", label: t("agentsHome.shelf.agents") },
            {
              value: "archived",
              label:
                archivedCount > 0
                  ? t("agentsHome.shelf.archivedCount", { count: formatNumber(archivedCount) })
                  : t("agentsHome.shelf.archived"),
            },
          ]}
        />
      }
    >
      <DashboardPage>
        <DashboardHeader
          crumbsLabel={t("build.breadcrumb.label")}
          title={greeting}
          description={
            loading ? (
              " "
            ) : (
              <>
                <bdi dir="auto">{workspace.data?.name}</bdi> · {t("agentsHome.summary.agents", { count: all.length })} ·{" "}
                {t("agentsHome.summary.live", { count: live })}
              </>
            )
          }
          actions={
            <>
              {shelf !== "archived" ? (
                <HeaderSearch
                  label={t("agentsHome.search")}
                  value={query}
                  onChange={setQuery}
                  icon={<MagnifyingGlass />}
                />
              ) : null}
              {canCreate || canInvite ? (
                <SegmentedActions label={t("agentsHome.workspaceActions")}>
                  {canInvite ? (
                    <Link to="/w/$workspaceId/settings/members" params={{ workspaceId }} className={SEGMENT_ITEM}>
                      <UserPlus />
                      {t("agentsHome.invite")}
                    </Link>
                  ) : null}
                  {canCreate ? (
                    <Link
                      to="/w/$workspaceId/new-agent"
                      params={{ workspaceId }}
                      className={SEGMENT_ITEM}
                      data-primary=""
                    >
                      <Plus weight="bold" />
                      {t("agentsHome.newAgent")}
                    </Link>
                  ) : null}
                </SegmentedActions>
              ) : null}
              <DateChip date={now} locale={locale} />
            </>
          }
        />

        <SubscriptionNotice standing={quota.data?.standing} />

        {error ? (
          <ProblemBanner error={error} />
        ) : shelf === "archived" ? (
          <ArchivedAgents workspaceId={workspaceId} canManage={canManage} />
        ) : shelf === "agents" ? (
          <section aria-label={t("agentsHome.shelf.agents")} className="flex flex-col gap-6">
            <div className="flex items-center justify-end gap-4">
              {searchAndSort}
              <fieldset className="wk-segmented" aria-label={t("agentsHome.view")}>
                <button
                  type="button"
                  aria-pressed={view === "grid"}
                  aria-label={t("agentsHome.view.cards")}
                  title={t("agentsHome.view.cards")}
                  onClick={() => setView("grid")}
                >
                  <SquaresFour className="size-icon-lg" weight={view === "grid" ? "fill" : "regular"} />
                </button>
                <button
                  type="button"
                  aria-pressed={view === "list"}
                  aria-label={t("agentsHome.view.list")}
                  title={t("agentsHome.view.list")}
                  onClick={() => setView("list")}
                >
                  <ListBullets className="size-icon-lg" weight={view === "list" ? "bold" : "regular"} />
                </button>
              </fieldset>
            </div>
            {!loading && list.length === 0 && all.length > 0 ? (
              <p dir="auto" className="py-9 text-center text-body text-tertiary">
                {t("agentsHome.noMatch", { query })}
              </p>
            ) : view === "grid" ? (
              <div className="wk-agent-grid">
                {loading
                  ? [0, 1].map((i) => <CardSkeleton key={i} />)
                  : list.map((a, i) => (
                      <AgentCard
                        key={a.botId}
                        agent={a}
                        workspaceId={workspaceId}
                        activity={activity.data}
                        order={Math.min(i, stagger.build.maxItems - 1)}
                        canManage={canManage}
                      />
                    ))}
                {canCreate && !loading ? newAgent : null}
              </div>
            ) : (
              <Card flush label={t("agentsHome.table.label")}>
                {loading ? (
                  <TableSkeleton />
                ) : (
                  <AgentsTable list={list} workspaceId={workspaceId} activity={activity.data} canManage={canManage} />
                )}
              </Card>
            )}
          </section>
        ) : (
          <>
            <WidgetGrid>
              <StatCard
                icon={<ChatsCircle weight="duotone" />}
                tone="ink"
                value={messages.total}
                locale={locale}
                caption={t("agentsHome.stat.messages")}
                trend={{
                  label: changeLabel(messages, t, locale),
                  good: messages.change === null ? null : messages.change >= 0,
                }}
                loading={statsLoading}
              />
              <StatCard
                icon={<WarningCircle weight="duotone" />}
                tone="neutral"
                value={errors.total}
                locale={locale}
                caption={t("agentsHome.stat.errors")}
                trend={{
                  label:
                    errors.total === 0 && errors.change === null
                      ? t("agentsHome.stat.noErrors")
                      : changeLabel(errors, t, locale),
                  good: errors.change === null ? null : errors.change <= 0,
                }}
                loading={statsLoading}
              />
              <StatCard
                icon={<Robot weight="duotone" />}
                tone="highlight"
                value={live}
                locale={locale}
                caption={t("agentsHome.stat.live", { count: live })}
                trend={{ label: t("agentsHome.stat.drafts", { count: all.length - live }), good: null }}
                loading={loading}
              />
              {canCreate ? newAgent : null}
            </WidgetGrid>

            <WidgetGrid variant="split">
              <Card title={t("agentsHome.chart.title")} icon={<ChatsCircle />} busy={activity.isPending}>
                {activity.isPending ? (
                  <Skeleton className="h-chart w-full" />
                ) : activity.isError ? (
                  <p className="text-body text-tertiary">{t("agentsHome.chart.failed")}</p>
                ) : days.every((d) => d.value === 0) ? (
                  <EmptyState title={t("agentsHome.chart.empty.title")} detail={t("agentsHome.chart.empty.detail")} />
                ) : (
                  <LineChart
                    label={t("agentsHome.chart.label")}
                    valueName={t("agentsHome.chart.value")}
                    statusName={t("agentsHome.chart.status")}
                    days={days}
                    locale={locale}
                  />
                )}
              </Card>
              <PlanCards workspaceId={workspaceId} />
            </WidgetGrid>

            <WidgetGrid variant="split">
              <Card
                flush
                title={
                  <>
                    {t("agentsHome.agents.title")}{" "}
                    <span className="font-normal text-tertiary">{t("agentsHome.agents.lastWeek")}</span>
                  </>
                }
                icon={<Robot />}
                actions={searchAndSort}
              >
                {loading ? (
                  <TableSkeleton />
                ) : all.length === 0 ? (
                  <EmptyState
                    title={t("agentsHome.agents.empty.title")}
                    detail={t(canCreate ? "agentsHome.agents.empty.canCreate" : "agentsHome.agents.empty.cannotCreate")}
                  />
                ) : list.length === 0 ? (
                  <p dir="auto" className="px-8 py-9 text-center text-body text-tertiary">
                    {t("agentsHome.noMatch", { query })}
                  </p>
                ) : (
                  <AgentsTable list={list} workspaceId={workspaceId} activity={activity.data} canManage={canManage} />
                )}
              </Card>
              <ActivityCard workspaceId={workspaceId} agents={all} />
            </WidgetGrid>
          </>
        )}
      </DashboardPage>
    </AppShell>
  );
}
