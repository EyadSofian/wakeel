import {
  BookOpenText,
  CaretDoubleLeft,
  CaretDoubleRight,
  CaretUpDown,
  ChatsCircle,
  Check,
  GearSix,
  type Icon,
  Moon,
  PlugsConnected,
  Plus,
  Robot,
  SignOut as SignOutIcon,
  SquaresFour,
  Sun,
  Table,
  UsersThree,
} from "@phosphor-icons/react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { useSyncExternalStore } from "react";
import { ApiError } from "../api/client";
import { useSession, useSignOut, useWorkspace, useWorkspaces } from "../api/queries";
import { useAgencies } from "../routes/agency/AgencyScreen";
import { Menu, MenuItem } from "./Menu";
import { markSignOut } from "./sign-out-intent";

/**
 * ADR-089: the app sidebar of the 2026-12-12 reference. The workspace and its plan at the top, then
 * the pages that exist: Agents always; the open agent's Knowledge, Tables, Integrations and
 * Conversations while one is open; then Team, Workspaces (with agencies) and Settings; the person
 * and their role at the bottom. A row with no screen behind it (Overview, Analytics, Billing) is
 * left out rather than linked to nothing.
 */

type To =
  | "/w/$workspaceId"
  | "/w/$workspaceId/b/$botId/runs"
  | "/w/$workspaceId/b/$botId/knowledge"
  | "/w/$workspaceId/b/$botId/tables"
  | "/w/$workspaceId/b/$botId/connections"
  | "/w/$workspaceId/agency"
  | "/w/$workspaceId/settings/members"
  | "/w/$workspaceId/settings/general";

interface Item {
  label: string;
  icon: Icon;
  to: To;
}

/** The open agent's pages, under Agents (ADR-089). */
const AGENT_ITEMS: Item[] = [
  { label: "Knowledge", icon: BookOpenText, to: "/w/$workspaceId/b/$botId/knowledge" },
  { label: "Tables", icon: Table, to: "/w/$workspaceId/b/$botId/tables" },
  { label: "Integrations", icon: PlugsConnected, to: "/w/$workspaceId/b/$botId/connections" },
  { label: "Conversations", icon: ChatsCircle, to: "/w/$workspaceId/b/$botId/runs" },
];

/** After the divider: who works here, the agency's workspaces, and the rest of the settings. */
const WORKSPACE: Item[] = [
  { label: "Team", icon: UsersThree, to: "/w/$workspaceId/settings/members" },
  { label: "Workspaces", icon: SquaresFour, to: "/w/$workspaceId/agency" },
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
                <span className="truncate text-small text-tertiary">{planLabel(workspace.data?.plan)}</span>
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

/** "Business plan", from the workspace's plan id (ADR-085). */
export function planLabel(plan: string | null | undefined): string {
  if (!plan) return "";
  return `${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan`;
}

/** "Owner", from the person's role in the workspace. */
export function roleLabel(role: string | null | undefined): string {
  if (!role) return "";
  return `${role.charAt(0).toUpperCase()}${role.slice(1)}`;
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

function UserMenu({ workspaceId, collapsed }: { workspaceId: string; collapsed: boolean }) {
  const session = useSession();
  const workspace = useWorkspace(workspaceId);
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
              <span className="truncate text-small text-tertiary" title={user?.email ?? ""}>
                {roleLabel(workspace.data?.role) || user?.email || ""}
              </span>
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
  const [collapsed, toggle] = useSidebarCollapsed();
  const path = useLocation({ select: (l) => l.pathname });
  const inSettings = path.includes("/settings/") && !path.includes("/settings/members");
  // Build and Test belong to Agents: the open agent's other pages have rows of their own.
  const inAgent = botId !== undefined && /\/b\/[^/]+(\/test)?\/?$/.test(path);
  // An api without agencies (before migration 0028) answers 404: Workspaces is left out.
  const agencies = useAgencies();
  const agencyMissing = agencies.error instanceof ApiError && agencies.error.problem.status === 404;
  const row = (item: Item, extra: { exact?: boolean; section?: boolean } = {}) => (
    <NavItem
      key={item.label}
      item={item}
      workspaceId={workspaceId ?? ""}
      botId={botId}
      collapsed={collapsed}
      {...extra}
    />
  );
  return (
    <aside
      className={`wk-sidebar ${collapsed ? "wk-sidebar--collapsed w-sidebar-collapsed" : "w-sidebar"}`}
      aria-label="Studio"
    >
      <div className="wk-side__brand">
        <img src={BRAND.logo.mark} alt="" className="size-tile-sm object-contain" />
        {collapsed ? null : <span className="flex-1 text-title font-semibold text-primary">{BRAND.name}</span>}
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
          title={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
          className={`wk-side__collapse ${collapsed ? "wk-side__collapse--floating" : ""}`}
        >
          {collapsed ? (
            <CaretDoubleRight className="wk-flip-rtl size-icon" aria-hidden="true" />
          ) : (
            <CaretDoubleLeft className="wk-flip-rtl size-icon" aria-hidden="true" />
          )}
        </button>
      </div>
      {workspaceId ? (
        <>
          <div className="wk-side__switcher">
            <WorkspaceMenu workspaceId={workspaceId} collapsed={collapsed} />
          </div>
          <nav className="wk-side__nav" aria-label="Pages">
            {row({ label: "Agents", icon: Robot, to: "/w/$workspaceId" }, { exact: true, section: inAgent })}
            {botId ? AGENT_ITEMS.map((item) => row(item)) : null}
            <span className="wk-side__rule" aria-hidden="true" />
            {WORKSPACE.filter((item) => item.label !== "Workspaces" || !agencyMissing).map((item) =>
              row(item, { section: item.label === "Settings" && inSettings }),
            )}
          </nav>
          <div className="wk-side__foot">
            <UserMenu workspaceId={workspaceId} collapsed={collapsed} />
          </div>
        </>
      ) : null}
    </aside>
  );
}
