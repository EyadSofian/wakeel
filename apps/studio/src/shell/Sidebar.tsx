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
import { FRAME_CARD, FRAME_ITEM, FrameGroup, FrameItemBody, FrameNav, Monogram, useTheme } from "@wakeel/ui";
import { useSyncExternalStore } from "react";
import { ApiError } from "../api/client";
import { useQuota, useSession, useSignOut, useWorkspace, useWorkspaces } from "../api/queries";
import { useAgencies } from "../routes/agency/AgencyScreen";
import { Menu, MenuItem } from "./Menu";
import { markSignOut } from "./sign-out-intent";

/**
 * ADR-092: the dark labelled column of the shared dashboard frame, with the active row cut into the
 * content. Rows and routes are ADR-089's: the app sidebar of the 2026-12-12 reference. The workspace and its plan at the top, then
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

/** Initials moved to @wakeel/ui (ADR-092); re-exported for the screens that import it from here. */
export { initials } from "@wakeel/ui";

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
      className={FRAME_ITEM}
    >
      {({ isActive }) => (
        <FrameItemBody
          icon={<Glyph weight={isActive || section ? "duotone" : "regular"} />}
          label={item.label}
          collapsed={collapsed}
        />
      )}
    </Link>
  );
}

function WorkspaceMenu({ workspaceId, collapsed }: { workspaceId: string; collapsed: boolean }) {
  const navigate = useNavigate();
  const workspace = useWorkspace(workspaceId);
  const workspaces = useWorkspaces();
  // The plan in force (trial or grant included) comes from /quota, the source the home's plan card
  // and usage read; the stored plan id is only the fallback for a role that cannot read quota.
  const quota = useQuota(workspaceId);
  const plan = quota.data?.planKey ?? workspace.data?.plan;
  const name = workspace.data?.name ?? "";
  return (
    <Menu
      label="Switch workspace"
      triggerClassName={FRAME_CARD}
      trigger={
        <>
          <Monogram name={name} />
          {collapsed ? null : (
            <>
              <span className="wk-frame-card__text">
                <span className="wk-frame-card__title">
                  <bdi dir="auto">{name || " "}</bdi>
                </span>
                <span className="wk-frame-card__meta">{planLabel(plan)}</span>
              </span>
              <CaretUpDown className="size-icon shrink-0" aria-hidden="true" />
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
      triggerClassName={`${FRAME_CARD} wk-frame-card--quiet`}
      trigger={
        <>
          <Monogram name={user?.name ?? user?.email ?? ""} shape="round" />
          {collapsed ? null : (
            <span className="wk-frame-card__text">
              <span className="wk-frame-card__title">
                <bdi dir="auto">{user?.name ?? ""}</bdi>
              </span>
              <span className="wk-frame-card__meta" title={user?.email ?? ""}>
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
  // New agent belongs to Agents too: it is where an agent starts.
  const inAgent = (botId !== undefined && /\/b\/[^/]+(\/test)?\/?$/.test(path)) || path.endsWith("/new-agent");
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
  const collapseLabel = collapsed ? "Expand the sidebar" : "Collapse the sidebar";
  return (
    <FrameNav
      label="Studio"
      collapsed={collapsed}
      brand={
        <>
          <img src={BRAND.logo.mark} alt="" className="size-tile-sm object-contain" />
          {collapsed ? null : <span className="truncate">{BRAND.name}</span>}
        </>
      }
      top={workspaceId ? <WorkspaceMenu workspaceId={workspaceId} collapsed={collapsed} /> : undefined}
      footer={
        <>
          <button
            type="button"
            onClick={toggle}
            aria-label={collapseLabel}
            title={collapseLabel}
            aria-expanded={!collapsed}
            className={FRAME_ITEM}
          >
            <FrameItemBody
              icon={
                collapsed ? <CaretDoubleRight className="wk-flip-rtl" /> : <CaretDoubleLeft className="wk-flip-rtl" />
              }
              label="Collapse"
              collapsed={collapsed}
            />
          </button>
          {workspaceId ? <UserMenu workspaceId={workspaceId} collapsed={collapsed} /> : null}
        </>
      }
    >
      {workspaceId ? (
        <>
          <FrameGroup>
            {row({ label: "Agents", icon: Robot, to: "/w/$workspaceId" }, { exact: true, section: inAgent })}
          </FrameGroup>
          {botId ? <FrameGroup label="This agent">{AGENT_ITEMS.map((item) => row(item))}</FrameGroup> : null}
          <FrameGroup label="Workspace">
            {WORKSPACE.filter((item) => item.label !== "Workspaces" || !agencyMissing).map((item) =>
              row(item, { section: item.label === "Settings" && inSettings }),
            )}
          </FrameGroup>
        </>
      ) : null}
    </FrameNav>
  );
}
