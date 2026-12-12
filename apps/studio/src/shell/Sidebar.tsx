import {
  BookOpenText,
  Buildings,
  CaretUpDown,
  Check,
  GearSix,
  Graph,
  type Icon,
  Moon,
  Play,
  PlugsConnected,
  Plus,
  Pulse,
  Robot,
  SignOut as SignOutIcon,
  Sun,
  Table,
} from "@phosphor-icons/react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { useSyncExternalStore } from "react";
import { useAgents } from "../agents/api";
import { AgentAvatar } from "../agents/appearance";
import { ApiError } from "../api/client";
import { useSession, useSignOut, useWorkspace, useWorkspaces } from "../api/queries";
import { useAgencies } from "../routes/agency/AgencyScreen";
import { Menu, MenuItem } from "./Menu";
import { markSignOut } from "./sign-out-intent";

/**
 * ADR-086: one labelled sidebar on every screen, expanded unless the person collapses it. The
 * workspace at the top, then Agents, the open agent's pages in two groups (set it up, then take it
 * live), the workspace's own pages, and the signed-in person at the bottom.
 */

type To =
  | "/w/$workspaceId"
  | "/w/$workspaceId/b/$botId"
  | "/w/$workspaceId/b/$botId/test"
  | "/w/$workspaceId/b/$botId/runs"
  | "/w/$workspaceId/b/$botId/knowledge"
  | "/w/$workspaceId/b/$botId/tables"
  | "/w/$workspaceId/b/$botId/connections"
  | "/w/$workspaceId/agency"
  | "/w/$workspaceId/settings/general";

interface Item {
  label: string;
  icon: Icon;
  to: To;
}

/** The open agent's pages, in the order someone builds it (ADR-086). */
const AGENT_GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Set up",
    items: [
      { label: "Build", icon: Graph, to: "/w/$workspaceId/b/$botId" },
      { label: "Knowledge", icon: BookOpenText, to: "/w/$workspaceId/b/$botId/knowledge" },
      { label: "Tables", icon: Table, to: "/w/$workspaceId/b/$botId/tables" },
    ],
  },
  {
    label: "Go live",
    items: [
      { label: "Test", icon: Play, to: "/w/$workspaceId/b/$botId/test" },
      { label: "Connections", icon: PlugsConnected, to: "/w/$workspaceId/b/$botId/connections" },
      { label: "Runs", icon: Pulse, to: "/w/$workspaceId/b/$botId/runs" },
    ],
  },
];

/** Members, Models and API keys are tabs of Settings (ADR-086), so the sidebar stays short. */
const WORKSPACE: Item[] = [
  { label: "Agency", icon: Buildings, to: "/w/$workspaceId/agency" },
  { label: "Settings", icon: GearSix, to: "/w/$workspaceId/settings/general" },
];

/** One remembered choice for every screen; nothing starts collapsed (ADR-086). */
const listeners = new Set<() => void>();
const STORAGE_KEY = "wakeel-studio-sidebar";

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Whether the sidebar shows icons only, shared by the sidebar and the top bar's toggle. */
export function useSidebarCollapsed(): [boolean, () => void] {
  const collapsed = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    readCollapsed,
    () => false,
  );
  const toggle = () => {
    try {
      localStorage.setItem(STORAGE_KEY, collapsed ? "expanded" : "collapsed");
    } catch {
      // Without storage the choice lasts for this page only.
    }
    for (const notify of listeners) notify();
  };
  return [collapsed, toggle];
}

/** Initials for an avatar: the first letters of the first two words, any script. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((w) => Array.from(w)[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

function NavItem({
  item,
  workspaceId,
  botId,
  collapsed,
  exact = false,
  section = false,
}: {
  item: Item;
  workspaceId: string;
  botId: string | undefined;
  collapsed: boolean;
  /** Active only on this exact page (Agents, Build), not on the pages under it. */
  exact?: boolean;
  /** Active for a whole section the link only opens the first page of (Settings and its tabs). */
  section?: boolean;
}) {
  const Glyph = item.icon;
  return (
    <Link
      to={item.to}
      params={{ workspaceId, botId: botId ?? "" }}
      activeOptions={{ exact }}
      {...(section ? { "data-status": "active", "aria-current": "page" as const } : {})}
      title={collapsed ? item.label : undefined}
      className={`wk-nav-item ${collapsed ? "wk-nav-item--icon" : ""}`}
    >
      {({ isActive }) => (
        <>
          <Glyph
            className="size-icon-lg shrink-0"
            weight={isActive || section ? "duotone" : "regular"}
            aria-hidden="true"
          />
          {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
        </>
      )}
    </Link>
  );
}

function WorkspaceMenu({ workspaceId, collapsed }: { workspaceId: string; collapsed: boolean }) {
  const navigate = useNavigate();
  const workspace = useWorkspace(workspaceId);
  const workspaces = useWorkspaces();
  const name = workspace.data?.name ?? "";
  const tile = (
    <span className="wk-workspace-tile" aria-hidden="true">
      {initials(name)}
    </span>
  );
  return (
    <Menu
      label="Switch workspace"
      triggerClassName={`wk-side-card w-full ${collapsed ? "wk-side-card--icon" : ""}`}
      trigger={
        <>
          {tile}
          {collapsed ? null : (
            <>
              <span className="flex min-w-0 flex-1 flex-col text-start">
                <span className="truncate text-body font-semibold text-primary">
                  <bdi dir="auto">{name || " "}</bdi>
                </span>
                <span className="truncate text-small capitalize text-tertiary">
                  {workspace.data?.role ?? workspace.data?.plan ?? ""}
                </span>
              </span>
              <CaretUpDown className="size-icon shrink-0 text-tertiary" aria-hidden="true" />
            </>
          )}
        </>
      }
    >
      {(close) => (
        <>
          {(workspaces.data ?? []).map((w) => (
            <MenuItem
              key={w.id}
              icon={w.id === workspaceId ? <Check weight="bold" /> : <span />}
              onSelect={() => {
                close();
                void navigate({ to: "/w/$workspaceId", params: { workspaceId: w.id } });
              }}
            >
              <span dir="auto">{w.name}</span>
            </MenuItem>
          ))}
          <span className="my-1 border-t border-hairline" aria-hidden="true" />
          <MenuItem
            icon={<Plus />}
            onSelect={() => {
              close();
              void navigate({ to: "/new" });
            }}
          >
            New workspace
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

function useTheme(): [string, () => void] {
  const theme = useSyncExternalStore(
    (notify) => {
      const observer = new MutationObserver(notify);
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      return () => observer.disconnect();
    },
    // Light is the Studio's standard theme; dark only when chosen (owner, 2026-12-11).
    () => (document.documentElement.dataset["theme"] === "dark" ? "dark" : "light"),
    () => "light",
  );
  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset["theme"] = next;
    try {
      localStorage.setItem("wakeel-studio-theme", next);
    } catch {
      // The theme still switches for this page.
    }
  };
  return [theme, toggle];
}

function UserMenu({ collapsed }: { collapsed: boolean }) {
  const session = useSession();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const [theme, toggleTheme] = useTheme();
  const user = session.data?.user;
  return (
    <Menu
      label="Account"
      side="top"
      triggerClassName={`wk-side-user w-full ${collapsed ? "wk-side-card--icon" : ""}`}
      trigger={
        <>
          <span className="wk-user-avatar" aria-hidden="true">
            {initials(user?.name ?? user?.email ?? "")}
          </span>
          {collapsed ? null : (
            <span className="flex min-w-0 flex-1 flex-col text-start">
              <span className="truncate text-body font-medium text-primary">
                <bdi dir="auto">{user?.name ?? ""}</bdi>
              </span>
              <span className="truncate text-small text-tertiary">{user?.email ?? ""}</span>
            </span>
          )}
        </>
      }
    >
      {(close) => (
        <>
          <MenuItem
            icon={theme === "dark" ? <Sun /> : <Moon />}
            onSelect={() => {
              close();
              toggleTheme();
            }}
          >
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </MenuItem>
          <MenuItem
            icon={<SignOutIcon />}
            onSelect={() => {
              close();
              markSignOut();
              signOut.mutate(undefined, {
                onSettled: () => void navigate({ to: "/sign-in", replace: true }),
              });
            }}
          >
            Sign out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

export function Sidebar({ workspaceId, botId }: { workspaceId?: string; botId?: string }) {
  const [collapsed] = useSidebarCollapsed();
  const path = useLocation({ select: (l) => l.pathname });
  const inSettings = path.includes("/settings/");
  const agents = useAgents(workspaceId ?? "", workspaceId !== undefined && botId !== undefined);
  const agent = agents.data?.find((a) => a.botId === botId);
  const agentName = agent?.name;
  // An api without agencies (before migration 0028) answers 404: the Agency page is left out.
  const agencies = useAgencies();
  const agencyMissing = agencies.error instanceof ApiError && agencies.error.problem.status === 404;
  return (
    <aside
      className={`wk-sidebar ${collapsed ? "wk-sidebar--collapsed w-sidebar-collapsed" : "w-sidebar"}`}
      aria-label="Studio"
    >
      <div className="wk-side__brand">
        <img src={BRAND.logo.mark} alt="" className="size-tile-sm object-contain" />
        {collapsed ? null : <span className="text-title font-semibold text-primary">{BRAND.name}</span>}
      </div>
      {workspaceId ? (
        <>
          <div className="wk-side__switcher">
            <WorkspaceMenu workspaceId={workspaceId} collapsed={collapsed} />
          </div>
          <nav className="wk-side__nav" aria-label="Pages">
            <NavItem
              item={{ label: "Agents", icon: Robot, to: "/w/$workspaceId" }}
              workspaceId={workspaceId}
              botId={botId}
              collapsed={collapsed}
              exact
            />
            {botId ? (
              <div className="wk-side__group">
                <div
                  className={`wk-side-card wk-side-card--static ${collapsed ? "wk-side-card--icon" : ""}`}
                  title={agentName}
                >
                  <AgentAvatar
                    appearance={agent?.appearance}
                    botId={botId}
                    className="wk-sidebar-agent-tile"
                    iconClassName="size-icon"
                  />
                  {collapsed ? (
                    <span className="sr-only">{agentName || "Agent"}</span>
                  ) : (
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-body font-semibold text-primary">
                        <bdi dir="auto">{agentName || "Agent"}</bdi>
                      </span>
                      <span className="text-small text-tertiary">{agent?.publishedVersionId ? "Live" : "Draft"}</span>
                    </span>
                  )}
                </div>
                {AGENT_GROUPS.map((group) => (
                  <div key={group.label} className="wk-side__subgroup">
                    {collapsed ? (
                      <span className="wk-side__rule" aria-hidden="true" />
                    ) : (
                      <p className="wk-side__label">{group.label}</p>
                    )}
                    {group.items.map((item) => (
                      <NavItem
                        key={item.label}
                        item={item}
                        workspaceId={workspaceId}
                        botId={botId}
                        collapsed={collapsed}
                        exact={item.label === "Build"}
                      />
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            <div className="wk-side__group">
              {collapsed ? (
                <span className="wk-side__rule" aria-hidden="true" />
              ) : (
                <p className="wk-side__label">Workspace</p>
              )}
              {WORKSPACE.filter((item) => item.label !== "Agency" || !agencyMissing).map((item) => (
                <NavItem
                  key={item.label}
                  item={item}
                  workspaceId={workspaceId}
                  botId={botId}
                  collapsed={collapsed}
                  section={item.label === "Settings" && inSettings}
                />
              ))}
            </div>
          </nav>
          <div className="wk-side__foot">
            <UserMenu collapsed={collapsed} />
          </div>
        </>
      ) : null}
    </aside>
  );
}
