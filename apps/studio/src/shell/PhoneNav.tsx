import { Link, useLocation } from "@tanstack/react-router";
import { Sheet } from "@wakeel/ui";
import { Menu } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useInboxCounts } from "../api/inbox-counts";
import { useWorkspace } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { navGroups, phoneRows } from "./nav-groups";
import { Sidebar } from "./Sidebar";
import { useSide } from "./sides";

/**
 * The column on a phone (ADR-141): the open side's main pages in a bar under the thumb, and the
 * whole column behind "More". Loaded only on a phone, so a computer never downloads it.
 */
export function PhoneNav({ workspaceId, botId }: { workspaceId: string; botId?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const pathname = useLocation({ select: (l) => l.pathname });
  const inThread = useLocation({ select: (l) => l.pathname.endsWith("/inbox") && "thread" in l.search });
  const workspace = useWorkspace(workspaceId).data;
  const side = useSide(pathname, workspace?.role, workspace?.permissions);
  const waiting = useInboxCounts(workspaceId, { everyMinute: true }).data?.unassigned ?? 0;
  const [open, setOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: arriving on another page closes the column
  useEffect(() => setOpen(false), [pathname]);
  // An open conversation takes the whole screen, as in any messenger; its header leads back.
  if (inThread) return null;
  const rows = phoneRows(
    navGroups({ side, inAgent: botId !== undefined, agencyMissing: false, permissions: workspace?.permissions }),
  );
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
              className="wk-phone-tab"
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
        <button ref={more} type="button" className="wk-phone-tab" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Menu aria-hidden="true" />
          <span className="wk-phone-tab__label">{t("workspace.nav.more")}</span>
        </button>
      </nav>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={workspace?.name ?? t("workspace.nav.label")}
        onCloseAutoFocus={() => more.current?.focus()}
      >
        <Sidebar workspaceId={workspaceId} {...(botId === undefined ? {} : { botId })} inSheet />
      </Sheet>
    </>
  );
}
