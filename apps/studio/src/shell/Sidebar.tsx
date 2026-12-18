import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { FRAME_CARD, FRAME_ITEM, FrameBrand, FrameGroup, FrameItemBody, FrameNav, Monogram } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import {
  BookOpenText,
  Bot,
  Check,
  ChevronsUpDown,
  Handshake,
  History,
  Inbox,
  LayoutGrid,
  ListChecks,
  type LucideIcon,
  MessageSquareText,
  MessagesSquare,
  PanelLeft,
  PencilRuler,
  Plug,
  PlugZap,
  Plus,
  Settings,
  SlidersHorizontal,
  Table,
  TrendingUp,
  UserRound,
  Users,
  Workflow,
} from "lucide-react";
import { useAgencies, useBots, useQuota, useWorkspace, useWorkspaces } from "../api/queries";
import { type LocaleContextValue, type MessageKey, useT } from "../i18n";
import { Menu, MenuItem } from "./Menu";
import { isWorkbench, useRail } from "./rail-state";

/**
 * ADR-092: the dark labelled column of the shared dashboard frame, with the active row cut into the
 * content. Rows and routes are ADR-089's: the app sidebar of the 2026-12-12 reference. The workspace and its plan at the top, then
 * the pages that exist: Agents always; the open agent's Knowledge, Tables, Integrations and
 * Conversations while one is open; then Team, Workspaces (with agencies) and Settings. A row with
 * no screen behind it (Overview, Analytics, Billing) is left out rather than linked to nothing.
 *
 * ADR-101: the person, the theme and the language moved to the top bar (`StudioUtilities`), and the
 * column folds on its own on the agent's workbench (`useRail`).
 */

type To =
  | "/w/$workspaceId"
  | "/w/$workspaceId/b/$botId"
  | "/w/$workspaceId/b/$botId/runs"
  | "/w/$workspaceId/b/$botId/versions"
  | "/w/$workspaceId/b/$botId/settings"
  | "/w/$workspaceId/b/$botId/knowledge"
  | "/w/$workspaceId/b/$botId/tables"
  | "/w/$workspaceId/b/$botId/connections"
  | "/w/$workspaceId/b/$botId/web-chat"
  | "/w/$workspaceId/inbox"
  | "/w/$workspaceId/contacts"
  | "/w/$workspaceId/channels"
  | "/w/$workspaceId/deals"
  | "/w/$workspaceId/tasks"
  | "/w/$workspaceId/pipelines"
  | "/w/$workspaceId/agency"
  | "/w/$workspaceId/usage"
  | "/w/$workspaceId/settings/members"
  | "/w/$workspaceId/settings/general";

/** A row as drawn: its label already in the reader's language (or the agent's own name). */
interface Item {
  label: string;
  icon: LucideIcon;
  to: To;
}

/** A fixed row: its label is a message, translated when the column renders. */
interface NavEntry {
  labelKey: MessageKey;
  icon: LucideIcon;
  to: To;
}

/** The open agent's pages, under Agents (ADR-089). */
const AGENT_ITEMS: NavEntry[] = [
  { labelKey: "workspace.nav.knowledge", icon: BookOpenText, to: "/w/$workspaceId/b/$botId/knowledge" },
  { labelKey: "workspace.nav.tables", icon: Table, to: "/w/$workspaceId/b/$botId/tables" },
  { labelKey: "workspace.nav.integrations", icon: PlugZap, to: "/w/$workspaceId/b/$botId/connections" },
  { labelKey: "webChat.nav", icon: MessageSquareText, to: "/w/$workspaceId/b/$botId/web-chat" },
  { labelKey: "conversations.title", icon: MessagesSquare, to: "/w/$workspaceId/b/$botId/runs" },
  { labelKey: "versions.title", icon: History, to: "/w/$workspaceId/b/$botId/versions" },
  { labelKey: "agentSettings.title", icon: SlidersHorizontal, to: "/w/$workspaceId/b/$botId/settings" },
];

/** The customer-facing products of the workspace (ADR-112): conversations, the people in them, and where they write. */
const CUSTOMERS: NavEntry[] = [
  { labelKey: "inbox.nav.inbox", icon: Inbox, to: "/w/$workspaceId/inbox" },
  { labelKey: "inbox.nav.contacts", icon: UserRound, to: "/w/$workspaceId/contacts" },
  { labelKey: "crm.nav.deals", icon: Handshake, to: "/w/$workspaceId/deals" },
  { labelKey: "crm.nav.tasks", icon: ListChecks, to: "/w/$workspaceId/tasks" },
  { labelKey: "inbox.nav.channels", icon: Plug, to: "/w/$workspaceId/channels" },
  { labelKey: "crm.nav.pipelines", icon: Workflow, to: "/w/$workspaceId/pipelines" },
];

/** After the divider: who works here, the agency's workspaces, and the rest of the settings. */
const WORKSPACE: NavEntry[] = [
  { labelKey: "usage.title", icon: TrendingUp, to: "/w/$workspaceId/usage" },
  { labelKey: "workspace.nav.team", icon: Users, to: "/w/$workspaceId/settings/members" },
  { labelKey: "workspace.nav.workspaces", icon: LayoutGrid, to: "/w/$workspaceId/agency" },
  { labelKey: "workspace.settings.title", icon: Settings, to: "/w/$workspaceId/settings/general" },
];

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
      {({ isActive }) => <FrameItemBody icon={<Glyph />} label={item.label} collapsed={collapsed} />}
    </Link>
  );
}

function WorkspaceMenu({ workspaceId, collapsed }: { workspaceId: string; collapsed: boolean }) {
  const t = useT();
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
      label={t("workspace.nav.switch")}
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
                <span className="wk-frame-card__meta">{planLabel(plan, t)}</span>
              </span>
              <ChevronsUpDown className="size-icon shrink-0" aria-hidden="true" />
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
              icon={w.id === workspaceId ? <Check /> : <span />}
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
            {t("auth.newWorkspace.heading")}
          </MenuItem>
        </>
      )}
    </Menu>
  );
}

/** "Business plan", from the workspace's plan id (ADR-085). The plan's name stays as it is. */
export function planLabel(plan: string | null | undefined, t: LocaleContextValue["t"]): string {
  if (!plan) return "";
  return t("workspace.nav.plan", { plan: `${plan.charAt(0).toUpperCase()}${plan.slice(1)}` });
}

export function Sidebar({ workspaceId, botId }: { workspaceId?: string; botId?: string }) {
  const path = useLocation({ select: (l) => l.pathname });
  const [collapsed, toggle] = useRail(path);
  const inSettings = path.includes("/settings/") && !path.includes("/settings/members");
  // Build and Test belong to Agents: the open agent's other pages have rows of their own.
  // New agent belongs to Agents too: it is where an agent starts.
  const inAgent = (botId !== undefined && isWorkbench(path)) || path.endsWith("/new-agent");
  // An api without agencies (before migration 0028) answers 404: Workspaces is left out.
  const agencies = useAgencies();
  const agencyMissing = agencies.error instanceof ApiError && agencies.error.problem.status === 404;
  // The open agent's own row, first under "This agent", so its Knowledge or Conversations page always
  // has a way back to the agent itself, not only to the list of agents (Eyad, 2026-12-13).
  const bots = useBots(workspaceId ?? "", { enabled: Boolean(workspaceId && botId) });
  const t = useT();
  const agentName = bots.data?.find((b) => b.id === botId)?.name ?? t("workspace.nav.agentFallback");
  const entry = ({ labelKey, icon, to }: NavEntry): Item => ({ label: t(labelKey), icon, to });
  const row = (item: Item, extra: { exact?: boolean; section?: boolean } = {}) => (
    <NavItem key={item.to} item={item} workspaceId={workspaceId ?? ""} botId={botId} collapsed={collapsed} {...extra} />
  );
  return (
    <FrameNav
      label={t("workspace.nav.label")}
      collapsed={collapsed}
      brand={
        <FrameBrand
          mark={<img src={BRAND.logo.mark} alt="" />}
          name={BRAND.name}
          collapsed={collapsed}
          onToggle={toggle}
          labels={{ expand: t("rail.expand"), collapse: t("rail.collapse") }}
          expandIcon={<PanelLeft />}
          collapseIcon={<PanelLeft />}
        />
      }
      top={workspaceId ? <WorkspaceMenu workspaceId={workspaceId} collapsed={collapsed} /> : undefined}
    >
      {workspaceId ? (
        <>
          <FrameGroup>
            {row(
              { label: t("workspace.nav.agents"), icon: Bot, to: "/w/$workspaceId" },
              { exact: true, section: !botId && inAgent },
            )}
          </FrameGroup>
          {botId ? (
            <FrameGroup label={t("workspace.nav.thisAgent")}>
              {row(
                { label: agentName, icon: PencilRuler, to: "/w/$workspaceId/b/$botId" },
                { exact: true, section: inAgent },
              )}
              {AGENT_ITEMS.map((item) => row(entry(item)))}
            </FrameGroup>
          ) : null}
          <FrameGroup>{CUSTOMERS.map((item) => row(entry(item)))}</FrameGroup>
          <FrameGroup label={t("workspace.nav.workspace")}>
            {WORKSPACE.filter((item) => item.to !== "/w/$workspaceId/agency" || !agencyMissing).map((item) =>
              row(entry(item), { section: item.to === "/w/$workspaceId/settings/general" && inSettings }),
            )}
          </FrameGroup>
        </>
      ) : null}
    </FrameNav>
  );
}
