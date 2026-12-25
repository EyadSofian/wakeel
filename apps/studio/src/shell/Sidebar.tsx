import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import { FRAME_CARD, FRAME_ITEM, FrameBrand, FrameGroup, FrameItemBody, FrameNav, Monogram } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { Check, ChevronsUpDown, type LucideIcon, PanelLeft, Plus } from "lucide-react";
import { Fragment } from "react";
import { useAgencies, useBots, useQuota, useWorkspace, useWorkspaces } from "../api/queries";
import { type LocaleContextValue, useT } from "../i18n";
import { Menu, MenuItem } from "./Menu";
import { type NavTo, navGroups } from "./nav-groups";
import { isWorkbench, useRail } from "./rail-state";
import { SideSwitch } from "./SideSwitch";
import { SIDE_HOME, type Side, sidesOpen, useSide } from "./sides";

/** Where an agent's web chat pages live, to open its sub-rows there (ADR-125). */
const webChatPath = (workspaceId: string, botId: string | undefined) => `/w/${workspaceId}/b/${botId ?? ""}/web-chat`;

/**
 * ADR-092: the dark labelled column of the shared dashboard frame, with the active row cut into the
 * content. ADR-125: it shows one level at a time (`navGroups`): the workspace's pages in short
 * labelled groups, or, with an agent open, that agent's pages under a way back to every agent.
 * ADR-135: the workspace's pages are split into Studio and Desk, and the switch is on top. A
 * row with no screen behind it is left out rather than linked to nothing.
 *
 * ADR-101: the person, the theme and the language moved to the top bar (`StudioUtilities`), and the
 * column folds on its own on the agent's workbench (`useRail`).
 */

type To = NavTo;

/** A row as drawn: its label already in the reader's language (or the agent's own name). */
interface Item {
  label: string;
  icon: LucideIcon;
  to: To;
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
  back = false,
  agent = false,
}: {
  item: Item;
  workspaceId: string;
  botId: string | undefined;
  collapsed: boolean;
  /** Active only on this exact page (Agents, Build), not on the pages under it. */
  exact?: boolean;
  /** Active for a whole section the link only opens the first page of (Settings and its tabs). */
  section?: boolean;
  /** The way back out of the open agent (ADR-125). */
  back?: boolean;
  /** The open agent's own row. */
  agent?: boolean;
}) {
  const Glyph = item.icon;
  return (
    <Link
      to={item.to}
      params={{ workspaceId, botId: botId ?? "" }}
      activeOptions={{ exact }}
      {...(section ? { "data-status": "active", "aria-current": "page" as const } : {})}
      title={collapsed ? item.label : undefined}
      className={[FRAME_ITEM, back ? "wk-nav-back" : "", agent ? "wk-nav-agent" : ""].filter(Boolean).join(" ")}
    >
      {() => <FrameItemBody icon={<Glyph />} label={item.label} collapsed={collapsed} />}
    </Link>
  );
}

function WorkspaceMenu({ workspaceId, side, collapsed }: { workspaceId: string; side: Side; collapsed: boolean }) {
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
                void navigate({ to: SIDE_HOME[side], params: { workspaceId: w.id } });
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

export function Sidebar({
  workspaceId,
  botId,
  inSheet = false,
}: {
  workspaceId?: string;
  botId?: string;
  /** Inside a phone's panel (ADR-141): always unfolded, and the panel's header stands for the brand. */
  inSheet?: boolean;
}) {
  const path = useLocation({ select: (l) => l.pathname });
  const [folded, toggle] = useRail(path);
  const collapsed = folded && !inSheet;
  const inSettings = path.includes("/settings/") && !/\/settings\/(members|integrations)/.test(path);
  // Build and Test belong to the agent's own row: the open agent's other pages have rows of their own.
  // New agent belongs to Agents: it is where an agent starts.
  const onWorkbench = botId !== undefined && isWorkbench(path);
  const onNewAgent = path.endsWith("/new-agent");
  // An api without agencies (before migration 0028) answers 404: Workspaces is left out.
  const agencies = useAgencies();
  const agencyMissing = agencies.error instanceof ApiError && agencies.error.problem.status === 404;
  // ADR-125: with an agent open the column shows that agent's pages only, under a way back.
  const bots = useBots(workspaceId ?? "", { enabled: Boolean(workspaceId && botId) });
  const workspace = useWorkspace(workspaceId ?? "");
  const t = useT();
  const agentName = bots.data?.find((b) => b.id === botId)?.name ?? t("workspace.nav.agentFallback");
  const side = useSide(path, workspace.data?.role, workspace.data?.permissions);
  const groups = navGroups({
    side,
    inAgent: botId !== undefined,
    agencyMissing,
    permissions: workspace.data?.permissions,
  });
  const search = useLocation({ select: (l) => l.search as Record<string, unknown> });
  const webChatTab = typeof search["tab"] === "string" ? search["tab"] : "identity";
  return (
    <FrameNav
      label={t("workspace.nav.label")}
      collapsed={collapsed}
      brand={
        inSheet ? undefined : (
          <FrameBrand
            mark={<img src={BRAND.logo.mark} alt="" />}
            name={BRAND.name}
            collapsed={collapsed}
            onToggle={toggle}
            labels={{ expand: t("rail.expand"), collapse: t("rail.collapse") }}
            expandIcon={<PanelLeft />}
            collapseIcon={<PanelLeft />}
          />
        )
      }
      top={
        workspaceId ? (
          <>
            <WorkspaceMenu workspaceId={workspaceId} side={side} collapsed={collapsed} />
            {sidesOpen(workspace.data?.permissions).length < 2 ? null : (
              <SideSwitch
                workspaceId={workspaceId}
                side={side}
                place={{ pathname: path, search }}
                collapsed={collapsed}
              />
            )}
          </>
        ) : undefined
      }
    >
      {workspaceId
        ? groups.map((group, index) => (
            <FrameGroup key={group.labelKey ?? `group-${index}`} label={group.labelKey ? t(group.labelKey) : undefined}>
              {group.rows.map((r) => (
                <Fragment key={r.to}>
                  <NavItem
                    item={{ label: r.agent ? agentName : t(r.labelKey), icon: r.icon, to: r.to }}
                    workspaceId={workspaceId}
                    botId={botId}
                    collapsed={collapsed}
                    back={r.back}
                    agent={r.agent}
                    exact={r.to === "/w/$workspaceId" || r.agent}
                    section={
                      r.back
                        ? false
                        : r.agent
                          ? onWorkbench
                          : r.to === "/w/$workspaceId"
                            ? onNewAgent
                            : r.to === "/w/$workspaceId/settings/general" && inSettings
                    }
                  />
                  {r.children && !collapsed && path.startsWith(webChatPath(workspaceId, botId)) ? (
                    <div className="wk-nav-children">
                      {r.children.map((c) => (
                        <Link
                          key={c.tab}
                          to={r.to}
                          params={{ workspaceId, botId: botId ?? "" }}
                          search={(prev: Record<string, unknown>) => ({ ...prev, tab: c.tab })}
                          className="wk-nav-child"
                          {...(c.tab === webChatTab ? { "aria-current": "page" as const } : {})}
                        >
                          {t(c.labelKey)}
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </Fragment>
              ))}
            </FrameGroup>
          ))
        : null}
    </FrameNav>
  );
}
