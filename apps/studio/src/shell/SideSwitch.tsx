import { Link } from "@tanstack/react-router";
import { FRAME_SIDE, FrameSideBody, FrameSides } from "@wakeel/ui";
import { Bot, Inbox, type LucideIcon } from "lucide-react";
import { useEffect } from "react";
import { useInboxCounts } from "../api/inbox-counts";
import { type MessageKey, useLocale, useT } from "../i18n";
import { type Place, placeOf, rememberPlace, SIDE_HOME, type Side } from "./sides";

const SIDES: { side: Side; name: MessageKey; icon: LucideIcon }[] = [
  { side: "build", name: "workspace.side.build", icon: Bot },
  { side: "serve", name: "workspace.side.serve", icon: Inbox },
];

/**
 * The switch between Studio and Diwan (ADR-135 §2). The other side opens where it was left in this
 * tab; the current side's link goes to its first page. Diwan carries the conversations nobody took.
 */
export function SideSwitch({
  workspaceId,
  side,
  place,
  collapsed,
}: {
  workspaceId: string;
  side: Side;
  place: Place;
  collapsed: boolean;
}) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  const waiting = useInboxCounts(workspaceId, { everyMinute: true }).data?.unassigned ?? 0;
  const { pathname, search } = place;
  useEffect(() => rememberPlace(workspaceId, { pathname, search }), [workspaceId, pathname, search]);
  return (
    <FrameSides label={t("workspace.side.label")}>
      {SIDES.map(({ side: to, name, icon: Glyph }) => {
        const left = to === side ? undefined : placeOf(workspaceId, to);
        const count = to === "serve" ? waiting : 0;
        const words = count > 0 ? t("workspace.side.waiting", { count }) : undefined;
        return (
          <Link
            key={to}
            // A remembered place is a finished address, so its path has nothing left to fill in.
            to={(left?.pathname ?? SIDE_HOME[to]) as (typeof SIDE_HOME)[Side]}
            params={{ workspaceId }}
            search={(left?.search ?? {}) as Record<string, never>}
            activeOptions={{ exact: true }}
            {...(to === side ? { "aria-current": "true" as const } : {})}
            title={[collapsed ? t(name) : null, words].filter(Boolean).join(" · ") || undefined}
            className={FRAME_SIDE}
          >
            <FrameSideBody
              icon={<Glyph />}
              label={t(name)}
              collapsed={collapsed}
              {...(words
                ? { count: { shown: count > 99 ? `${number.format(99)}+` : number.format(count), words } }
                : {})}
            />
          </Link>
        );
      })}
    </FrameSides>
  );
}
