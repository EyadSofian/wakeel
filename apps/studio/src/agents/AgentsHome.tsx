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
import { ApiError } from "@wakeel/web/api";
import { type CSSProperties, useMemo, useState, useSyncExternalStore } from "react";
import { useMembers, usePublicPlans, useQuota, useSession, useWorkspace } from "../api/queries";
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

function Stat({ label, stat, tone }: { label: string; stat: WeekStat; tone: "accent" | "error" }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-1">
        <span className="text-content font-semibold tabular-nums text-primary">
          {stat.total.toLocaleString("en")} {label}
        </span>
        <span className="text-small text-tertiary">{changeLabel(stat)}</span>
      </div>
      <Sparkline values={stat.series} tone={tone} label={`${label} per day, last 7 days`} />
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
              {agent.publishedVersionId ? <Badge tone="success">Live</Badge> : <Badge>Draft</Badge>}
              <span dir="auto">Edited {ago(agent.updatedAt)}</span>
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/w/$workspaceId/b/$botId/test"
            params={params}
            className={iconButton}
            aria-label={`Test ${agent.name}`}
            title="Test"
          >
            <Play className="size-icon-lg" />
          </Link>
          <Link
            to="/w/$workspaceId/b/$botId"
            params={params}
            className={iconButton}
            aria-label={`Edit ${agent.name}`}
            title="Edit"
          >
            <PencilSimple className="size-icon-lg" />
          </Link>
          <Menu
            label={`More for ${agent.name}`}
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
                  Runs
                </MenuItem>
                <MenuItem
                  icon={<BookOpenText />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/knowledge", params });
                  }}
                >
                  Knowledge
                </MenuItem>
                <MenuItem
                  icon={<PlugsConnected />}
                  onSelect={() => {
                    close();
                    void navigate({ to: "/w/$workspaceId/b/$botId/connections", params });
                  }}
                >
                  Connections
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
                      Archive agent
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
        <Stat label="Messages" stat={weekStat(data?.messages)} tone="accent" />
        <Stat label="Errors" stat={weekStat(data?.errors)} tone="error" />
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
  const activity = useRecentActivity(workspaceId);
  const members = useMembers(workspaceId);
  const refused = activity.error instanceof ApiError && activity.error.problem.status === 403;
  const nameOf = (entry: AuditEntryResponse) =>
    members.data?.find((m) => m.userId === entry.actor.id)?.name ??
    (entry.actor.type === "api_key" ? "An API key" : entry.actor.type === "system" ? "Wakeelk" : "Someone");
  const names = { agent: (id: string) => agents.find((a) => a.botId === id)?.name };
  return (
    <Card title="Recent activity" icon={<ClockCounterClockwise />} busy={activity.isPending}>
      {refused ? (
        <p className="text-body text-tertiary">Your role does not include the workspace's activity.</p>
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
        <p className="text-body text-tertiary">Activity could not be loaded. Reload the page to try again.</p>
      ) : (activity.data ?? []).length === 0 ? (
        <p className="text-body text-tertiary">Creating, publishing and inviting show up here.</p>
      ) : (
        <ol className="flex flex-col gap-6">
          {(activity.data ?? []).slice(0, 6).map((entry) => {
            const who = nameOf(entry);
            return (
              <li key={entry.id} className="flex gap-4">
                <Monogram name={who} shape="round" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p dir="auto" className="text-body text-primary">
                    <span className="font-medium">{who}</span> {describeActivity(entry, names)}
                  </p>
                  <span dir="auto" className="text-small text-tertiary">
                    {ago(entry.at)}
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
  const quota = useQuota(workspaceId);
  const plans = usePublicPlans();
  const plan = planSummary(quota.data, plans.data);
  const missing = quota.error instanceof ApiError && [403, 404].includes(quota.error.problem.status);
  if (missing) return null;
  const limits = quota.data?.limits;
  const used = quota.data?.used;
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <FeatureCard
        loading={quota.isPending}
        title={plan?.title ?? ""}
        detail={plan?.detail ?? (quota.isError ? "The plan could not be loaded. Reload the page to try again." : "")}
        chips={plan?.chips ?? []}
      />
      <Card title="Plan usage" icon={<Gauge />} busy={quota.isPending}>
        {quota.isPending ? (
          <div className="flex flex-col gap-6" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-6 w-full" />
            ))}
          </div>
        ) : !used ? (
          <p className="text-body text-tertiary">Usage could not be loaded. Reload the page to try again.</p>
        ) : (
          <>
            <ProgressRow label="AI turns this month" used={used.turnsPerMonth} limit={limits?.turnsPerMonth ?? null} />
            <ProgressRow label="Agents" used={used.agents} limit={limits ? limits.agents : null} />
            <ProgressRow label="Members" used={used.members} limit={limits?.members ?? null} />
            <ProgressRow
              label="Storage"
              used={used.storageBytes}
              limit={limits?.storageBytes ?? null}
              format={(n) => formatBytes(n)}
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
  const [archiving, setArchiving] = useState(false);
  const params = { workspaceId, botId: agent.botId };
  return (
    <div className="flex items-center justify-end gap-1">
      <Link
        to="/w/$workspaceId/b/$botId/test"
        params={params}
        className={iconButton}
        aria-label={`Test ${agent.name}`}
        title="Test"
      >
        <Play className="size-icon" />
      </Link>
      <Menu
        label={`More for ${agent.name}`}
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
              Edit
            </MenuItem>
            <MenuItem
              icon={<Pulse />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId/b/$botId/runs", params });
              }}
            >
              Conversations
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
                  Archive agent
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
  return (
    <Table label="Agents">
      <THead>
        <tr>
          <Th>Agent</Th>
          <Th>Status</Th>
          <Th className="text-end">
            Messages<span className="sr-only">, last 7 days</span>
          </Th>
          <Th className="text-end">
            Errors<span className="sr-only">, last 7 days</span>
          </Th>
          <Th>
            <span className="sr-only">Actions</span>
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
                      Edited {ago(a.updatedAt)}
                    </span>
                  </span>
                </Link>
              </Td>
              <Td>{a.publishedVersionId ? <Badge tone="success">Live</Badge> : <Badge>Draft</Badge>}</Td>
              <Td className="text-end tabular-nums">{weekStat(data?.messages).total.toLocaleString("en")}</Td>
              <Td className="text-end tabular-nums">{weekStat(data?.errors).total.toLocaleString("en")}</Td>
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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const SHELVES = ["overview", "agents", "archived"] as const;

export function AgentsHome({ workspaceId }: { workspaceId: string }) {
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
  const days = workspaceDays(activity.data);
  const now = new Date();
  const name = firstName(session.data?.user.name);
  const greeting = `Good ${dayPart(now.getHours())}${name ? `, ${name}` : ""}`;
  const statsLoading = loading || activity.isPending;
  const newAgent = (
    <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={ADD_CARD}>
      <AddCardBody icon={<Plus weight="bold" />} title="New agent" detail="Describe it, add your files, test it" />
    </Link>
  );

  const searchAndSort = (
    <>
      <button
        type="button"
        onClick={() => setSort(sort === "updated" ? "name" : "updated")}
        className="wk-tool-button"
        title={sort === "updated" ? "Sorted by last edited" : "Sorted by name"}
      >
        <ArrowsDownUp className="size-icon" />
        <span>{sort === "updated" ? "Last edited" : "Name"}</span>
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
          label="Show"
          title="View"
          value={shelf}
          onChange={setShelf}
          options={[
            { value: "overview", label: "Overview" },
            { value: "agents", label: "Agents" },
            { value: "archived", label: archivedCount > 0 ? `Archived (${archivedCount})` : "Archived" },
          ]}
        />
      }
    >
      <DashboardPage>
        <DashboardHeader
          title={greeting}
          description={
            loading ? (
              " "
            ) : (
              <>
                <bdi dir="auto">{workspace.data?.name}</bdi> · {plural(all.length, "agent", "agents")} · {live} live
              </>
            )
          }
          actions={
            <>
              {shelf !== "archived" ? (
                <HeaderSearch label="Search agents" value={query} onChange={setQuery} icon={<MagnifyingGlass />} />
              ) : null}
              {canCreate || canInvite ? (
                <SegmentedActions label="Workspace actions">
                  {canInvite ? (
                    <Link to="/w/$workspaceId/settings/members" params={{ workspaceId }} className={SEGMENT_ITEM}>
                      <UserPlus />
                      Invite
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
                      New agent
                    </Link>
                  ) : null}
                </SegmentedActions>
              ) : null}
              <DateChip date={now} />
            </>
          }
        />

        <SubscriptionNotice standing={quota.data?.standing} />

        {error ? (
          <ProblemBanner error={error} />
        ) : shelf === "archived" ? (
          <ArchivedAgents workspaceId={workspaceId} canManage={canManage} />
        ) : shelf === "agents" ? (
          <section aria-label="Agents" className="flex flex-col gap-6">
            <div className="flex items-center justify-end gap-4">
              {searchAndSort}
              <fieldset className="wk-segmented" aria-label="View">
                <button
                  type="button"
                  aria-pressed={view === "grid"}
                  aria-label="Cards"
                  title="Cards"
                  onClick={() => setView("grid")}
                >
                  <SquaresFour className="size-icon-lg" weight={view === "grid" ? "fill" : "regular"} />
                </button>
                <button
                  type="button"
                  aria-pressed={view === "list"}
                  aria-label="List"
                  title="List"
                  onClick={() => setView("list")}
                >
                  <ListBullets className="size-icon-lg" weight={view === "list" ? "bold" : "regular"} />
                </button>
              </fieldset>
            </div>
            {!loading && list.length === 0 && all.length > 0 ? (
              <p className="py-9 text-center text-body text-tertiary">No agent matches “{query}”.</p>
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
              <Card flush label="Agents">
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
                caption="Messages this week"
                trend={{ label: changeLabel(messages), good: messages.change === null ? null : messages.change >= 0 }}
                loading={statsLoading}
              />
              <StatCard
                icon={<WarningCircle weight="duotone" />}
                tone="neutral"
                value={errors.total}
                caption="Errors this week"
                trend={{
                  label: errors.total === 0 && errors.change === null ? "No errors this week" : changeLabel(errors),
                  good: errors.change === null ? null : errors.change <= 0,
                }}
                loading={statsLoading}
              />
              <StatCard
                icon={<Robot weight="duotone" />}
                tone="highlight"
                value={live}
                caption={live === 1 ? "Live agent" : "Live agents"}
                trend={{ label: `${plural(all.length - live, "draft", "drafts")}`, good: null }}
                loading={loading}
              />
              {canCreate ? newAgent : null}
            </WidgetGrid>

            <WidgetGrid variant="split">
              <Card title="Messages" icon={<ChatsCircle />} busy={activity.isPending}>
                {activity.isPending ? (
                  <Skeleton className="h-chart w-full" />
                ) : activity.isError ? (
                  <p className="text-body text-tertiary">Messages could not be loaded. Reload the page to try again.</p>
                ) : days.every((d) => d.value === 0) ? (
                  <EmptyState
                    title="No messages this week"
                    detail="The chart fills in once people talk to a live agent. Test chats are not counted."
                  />
                ) : (
                  <LineChart
                    label="Messages per day, last 7 days"
                    valueName="Messages"
                    statusName="Errors"
                    days={days}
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
                    Agents <span className="font-normal text-tertiary">· last 7 days</span>
                  </>
                }
                icon={<Robot />}
                actions={searchAndSort}
              >
                {loading ? (
                  <TableSkeleton />
                ) : all.length === 0 ? (
                  <EmptyState
                    title="No agents yet"
                    detail={
                      canCreate
                        ? "Use New agent: describe what it should do, drop in your files, and it is ready to test."
                        : "Agents built in this workspace appear here."
                    }
                  />
                ) : list.length === 0 ? (
                  <p className="px-8 py-9 text-center text-body text-tertiary">No agent matches “{query}”.</p>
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
