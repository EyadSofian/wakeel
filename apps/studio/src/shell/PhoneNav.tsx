import { Link, useLocation } from "@tanstack/react-router";
import { Sheet } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { Menu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useInboxCounts } from "../api/inbox-counts";
import { useAgencies, useBots, useWorkspace } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { type NavRow, navGroups, phoneRows } from "./nav-groups";
import { WorkspaceMenu } from "./Sidebar";
import { SideSwitch } from "./SideSwitch";
import { sidesOpen, useSide } from "./sides";

/**
 * The column on a phone (ADR-141): the open side's main pages in a bar under the thumb, and the
 * whole column behind "More", as a panel of tiles over the bar (ADR-143). Loaded only on a phone, so a
 * computer never downloads it.
 */
export function PhoneNav({ workspaceId, botId }: { workspaceId: string; botId?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const pathname = useLocation({ select: (l) => l.pathname });
  const search = useLocation({ select: (l) => l.search as Record<string, unknown> });
  const inThread = useLocation({ select: (l) => l.pathname.endsWith("/inbox") && "thread" in l.search });
  const workspace = useWorkspace(workspaceId).data;
  const side = useSide(pathname, workspace?.role, workspace?.permissions);
  const waiting = useInboxCounts(workspaceId, { everyMinute: true }).data?.unassigned ?? 0;
  const agencies = useAgencies();
  const bots = useBots(workspaceId, { enabled: botId !== undefined });
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: arriving on another page closes the column
  useEffect(() => setOpen(false), [pathname]);
  // An open conversation takes the whole screen, as in any messenger; its header leads back.
  if (inThread) return null;
  const agencyMissing = agencies.error instanceof ApiError && agencies.error.problem.status === 404;
  const groups = navGroups({ side, inAgent: botId !== undefined, agencyMissing, permissions: workspace?.permissions });
  const rows = phoneRows(groups);
  const agentName = bots.data?.find((b) => b.id === botId)?.name ?? t("workspace.nav.agentFallback");
  const params = { workspaceId, botId: botId ?? "" };
  const isHere = (r: NavRow) => {
    const at = r.to.replace("$workspaceId", workspaceId).replace("$botId", botId ?? "");
    if (r.to === "/w/$workspaceId/settings/general" && pathname.includes("/settings/"))
      return !groups.some((g) =>
        g.rows.some((o) => o.to !== r.to && pathname === o.to.replace("$workspaceId", workspaceId)),
      );
    // The workspace's and the agent's first pages begin every other address, so only they themselves count.
    return r.to === "/w/$workspaceId" || r.agent ? pathname === at : pathname.startsWith(at);
  };
  return (
    <>
      <nav className="wk-phone-bar" aria-label={t("workspace.nav.label")}>
        {rows.map((r) => {
          const Glyph = r.icon;
          const count = r.to === "/w/$workspaceId/inbox" ? waiting : 0;
          return (
            <Link
              key={r.to}
              to={r.to}
              params={{ workspaceId, botId: botId ?? "" }}
              activeOptions={{ exact: r.to === "/w/$workspaceId" || r.to === "/w/$workspaceId/b/$botId" }}
              className="wk-phone-tab wk-draws"
            >
              <Glyph className={r.back ? "wk-flip-rtl" : undefined} aria-hidden="true" />
              <span className="wk-phone-tab__label">{t(typeof r.phone === "string" ? r.phone : r.labelKey)}</span>
              {count > 0 ? (
                <>
                  <span className="wk-phone-tab__count" aria-hidden="true">
                    {new Intl.NumberFormat(locale).format(Math.min(count, 99))}
                    {count > 99 ? "+" : ""}
                  </span>
                  <span className="sr-only">{t("workspace.side.waiting", { count })}</span>
                </>
              ) : null}
            </Link>
          );
        })}
        <button
          ref={more}
          type="button"
          className="wk-phone-tab wk-draws"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <Menu aria-hidden="true" />
          <span className="wk-phone-tab__label">{t("workspace.nav.more")}</span>
        </button>
      </nav>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={workspace?.name ?? t("workspace.nav.label")}
        onCloseAutoFocus={() => more.current?.focus()}
        from="bottom"
        lead={<WorkspaceMenu workspaceId={workspaceId} side={side} collapsed={false} />}
      >
        <div className="wk-phone-menu">
          {sidesOpen(workspace?.permissions).length < 2 ? null : (
            <SideSwitch workspaceId={workspaceId} side={side} place={{ pathname, search }} collapsed={false} />
          )}
          {groups.map((g, i) => (
            <nav key={g.labelKey ?? `group-${i}`} aria-label={t(g.labelKey ?? "workspace.nav.label")}>
              {g.labelKey ? <p className="wk-phone-menu__label">{t(g.labelKey)}</p> : null}
              <ul className="wk-phone-menu__tiles">
                {g.rows.map((r) => {
                  const Glyph = r.icon;
                  return (
                    <li key={r.to}>
                      <Link
                        to={r.to}
                        params={params}
                        activeOptions={{ exact: true, includeSearch: false }}
                        aria-current={isHere(r) ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className="wk-phone-tile wk-draws"
                      >
                        <Glyph className={r.back ? "wk-flip-rtl" : undefined} aria-hidden="true" />
                        <span>{r.agent ? <bdi>{agentName}</bdi> : t(r.labelKey)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {g.rows
                .filter(
                  (r) =>
                    r.children &&
                    pathname.startsWith(r.to.replace("$workspaceId", workspaceId).replace("$botId", botId ?? "")),
                )
                .map((r) => (
                  <ul key={r.to} className="wk-phone-menu__sub">
                    {r.children?.map((c) => (
                      <li key={c.tab}>
                        <Link
                          to={r.to}
                          params={params}
                          search={(prev: Record<string, unknown>) => ({ ...prev, tab: c.tab })}
                          aria-current={c.tab === (search["tab"] ?? "identity") ? "page" : undefined}
                          onClick={() => setOpen(false)}
                        >
                          {t(c.labelKey)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ))}
            </nav>
          ))}
        </div>
      </Sheet>
    </>
  );
}
