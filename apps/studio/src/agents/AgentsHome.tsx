import {
  ArrowsDownUp,
  BookOpenText,
  DotsThree,
  ListBullets,
  MagnifyingGlass,
  PencilSimple,
  Play,
  PlugsConnected,
  Plus,
  Pulse,
  SquaresFour,
  Trash,
} from "@phosphor-icons/react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { AgentActivity, AuditEntryResponse } from "@wakeel/contracts";
import { Badge, buttonClasses, EmptyState, Skeleton, stagger, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { type CSSProperties, useMemo, useState, useSyncExternalStore } from "react";
import { ApiError } from "../api/client";
import { useMembers, useWorkspace } from "../api/queries";
import { AppShell } from "../shell/AppShell";
import { Menu, MenuItem } from "../shell/Menu";
import { ProblemBanner } from "../shell/ProblemBanner";
import { initials } from "../shell/Sidebar";
import { ArchiveAgentDialog, ArchivedAgents } from "./ArchiveAgent";
import { type AgentListItem, useAgentActivity, useAgents, useArchivedAgents, useRecentActivity } from "./api";
import { AgentAvatar } from "./appearance";
import { activityFor, ago, changeLabel, describeActivity, sparkPaths, type WeekStat, weekStat } from "./home-model";

/**
 * Workspace home (ADR-079 §3, ADR-080): every agent as a card with its live week (messages and
 * errors, with the change from the week before), the workspace's recent activity beside them, and
 * New agent. A list view shows the same agents as a table.
 */

const VIEW_KEY = "wakeel-studio-home-view";
const viewListeners = new Set<() => void>();
function useView(): ["grid" | "list", (v: "grid" | "list") => void] {
  const view = useSyncExternalStore(
    (n) => {
      viewListeners.add(n);
      return () => viewListeners.delete(n);
    },
    () => {
      try {
        return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
      } catch {
        return "grid";
      }
    },
    () => "grid" as const,
  );
  return [
    view,
    (v) => {
      try {
        localStorage.setItem(VIEW_KEY, v);
      } catch {
        // The view still switches for this page.
      }
      for (const n of viewListeners) n();
    },
  ];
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
              <span>Edited {ago(agent.updatedAt)}</span>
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

function ActivityPanel({ workspaceId, agents }: { workspaceId: string; agents: AgentListItem[] }) {
  const activity = useRecentActivity(workspaceId);
  const members = useMembers(workspaceId);
  const refused = activity.error instanceof ApiError && activity.error.problem.status === 403;
  const nameOf = (entry: AuditEntryResponse) =>
    members.data?.find((m) => m.userId === entry.actor.id)?.name ??
    (entry.actor.type === "api_key" ? "An API key" : entry.actor.type === "system" ? "Wakeelk" : "Someone");
  const names = { agent: (id: string) => agents.find((a) => a.botId === id)?.name };
  return (
    <aside aria-label="Recent activity" className="wk-activity-panel">
      <h2 className="text-title font-semibold text-primary">Recent activity</h2>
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
          {(activity.data ?? []).map((entry) => {
            const who = nameOf(entry);
            return (
              <li key={entry.id} className="flex gap-4">
                <span className="wk-user-avatar" aria-hidden="true">
                  {initials(who)}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="text-small text-tertiary">{ago(entry.at)}</span>
                  <p dir="auto" className="text-body text-primary">
                    <span className="font-medium">{who}</span> {describeActivity(entry, names)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function AgentsHome({ workspaceId }: { workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);
  const agents = useAgents(workspaceId);
  const activity = useAgentActivity(workspaceId);
  const [view, setView] = useView();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"updated" | "name">("updated");
  const [shelf, setShelf] = useState<"active" | "archived">("active");
  const canCreate = workspace.data?.permissions.includes("bot.create") ?? false;
  const canManage = workspace.data?.permissions.includes("bot.delete") ?? false;
  const archivedCount = useArchivedAgents(workspaceId).data?.length ?? 0;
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
  const name = workspace.data?.name ?? "";

  return (
    <AppShell title={<span className="text-primary">Agents</span>} workspaceId={workspaceId} active="Agents">
      <div className="wk-section-enter flex min-h-full flex-col gap-9 px-10 pb-11 pt-9">
        <header className="flex flex-wrap items-center gap-7">
          {loading ? (
            <Skeleton className="size-hero-tile rounded-xl" />
          ) : (
            <span className="wk-workspace-hero-tile" aria-hidden="true">
              {initials(name)}
            </span>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {loading ? (
              <Skeleton className="h-6 w-node" />
            ) : (
              <h1 dir="auto" className="truncate text-display font-semibold text-primary">
                {name}
              </h1>
            )}
            <p className="text-body text-tertiary">
              {loading ? " " : `${plural(all.length, "agent", "agents")} · ${live} live`}
            </p>
          </div>
          {canCreate ? (
            <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={buttonClasses("primary", "large")}>
              <Plus className="size-icon-lg" weight="bold" />
              New agent
            </Link>
          ) : null}
        </header>

        <div className="wk-home-columns">
          <section aria-label="Agents" className="flex min-w-0 flex-1 flex-col gap-6">
            <div className="flex items-center gap-4">
              <fieldset className="wk-segmented wk-segmented-text" aria-label="Show">
                <button type="button" aria-pressed={shelf === "active"} onClick={() => setShelf("active")}>
                  Agents
                </button>
                <button type="button" aria-pressed={shelf === "archived"} onClick={() => setShelf("archived")}>
                  Archived{archivedCount > 0 ? ` (${archivedCount})` : ""}
                </button>
              </fieldset>
              {shelf === "active" ? (
                <>
                  <label className="wk-search">
                    <MagnifyingGlass className="size-icon-lg shrink-0 text-tertiary" aria-hidden="true" />
                    <span className="sr-only">Search agents</span>
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search agents"
                      dir="auto"
                      className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none placeholder:text-tertiary"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setSort(sort === "updated" ? "name" : "updated")}
                    className="wk-tool-button"
                    title={sort === "updated" ? "Sorted by last edited" : "Sorted by name"}
                  >
                    <ArrowsDownUp className="size-icon-lg" />
                    <span>{sort === "updated" ? "Last edited" : "Name"}</span>
                  </button>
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
                </>
              ) : null}
            </div>

            {shelf === "archived" ? (
              <ArchivedAgents workspaceId={workspaceId} canManage={canManage} />
            ) : error ? (
              <ProblemBanner error={error} />
            ) : !loading && all.length === 0 ? (
              <div className="wk-dashboard-table">
                <EmptyState
                  title="No agents yet"
                  detail={
                    canCreate
                      ? "Use New agent: describe what it should do, drop in your files, and it is ready to test."
                      : "Agents built in this workspace appear here."
                  }
                />
              </div>
            ) : !loading && list.length === 0 ? (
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
              </div>
            ) : (
              <div className="wk-dashboard-table">
                <Table label="Agents">
                  <THead>
                    <tr>
                      <Th>Agent</Th>
                      <Th>Status</Th>
                      <Th>Messages, 7 days</Th>
                      <Th>Model</Th>
                      <Th>Edited</Th>
                    </tr>
                  </THead>
                  <tbody>
                    {list.map((a) => (
                      <Tr key={a.botId}>
                        <Td>
                          <Link
                            to="/w/$workspaceId/b/$botId"
                            params={{ workspaceId, botId: a.botId }}
                            className="flex min-w-0 items-center gap-5"
                          >
                            <AgentAvatar appearance={a.appearance} botId={a.botId} />
                            <span dir="auto" className="truncate text-body font-medium text-primary">
                              {a.name}
                            </span>
                          </Link>
                        </Td>
                        <Td>{a.publishedVersionId ? <Badge tone="success">Live</Badge> : <Badge>Draft</Badge>}</Td>
                        <Td>
                          <span className="tabular-nums">
                            {weekStat(activityFor(activity.data, a.botId)?.messages).total.toLocaleString("en")}
                          </span>
                        </Td>
                        <Td>
                          <span className="text-small text-secondary">{a.model}</span>
                        </Td>
                        <Td>{ago(a.updatedAt)}</Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </section>
          <ActivityPanel workspaceId={workspaceId} agents={all} />
        </div>
      </div>
    </AppShell>
  );
}
