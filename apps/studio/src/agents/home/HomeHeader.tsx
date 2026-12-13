// The home's header: the greeting, the workspace summary, search, invite, new agent and the date.
import { Link } from "@tanstack/react-router";
import { DashboardHeader, DateChip, dayPart, HeaderSearch, SEGMENT_ITEM, SegmentedActions } from "@wakeel/ui";
import { Plus, Search, UserPlus } from "lucide-react";
import { useSession } from "../../api/queries";
import { type MessageKey, useLocale } from "../../i18n";
import { firstName } from "../home-model";

const GREETING = {
  morning: ["agentsHome.greeting.morning", "agentsHome.greeting.morningNamed"],
  afternoon: ["agentsHome.greeting.afternoon", "agentsHome.greeting.afternoonNamed"],
  evening: ["agentsHome.greeting.evening", "agentsHome.greeting.eveningNamed"],
} as const satisfies Record<ReturnType<typeof dayPart>, readonly [MessageKey, MessageKey]>;

export function HomeHeader({
  workspaceId,
  workspaceName,
  loading,
  agentCount,
  live,
  showSearch,
  query,
  onQuery,
  canCreate,
  canInvite,
}: {
  workspaceId: string;
  workspaceName: string | undefined;
  loading: boolean;
  agentCount: number;
  live: number;
  /** The archive has no search. */
  showSearch: boolean;
  query: string;
  onQuery: (query: string) => void;
  canCreate: boolean;
  canInvite: boolean;
}) {
  const { t, locale } = useLocale();
  const session = useSession();
  const now = new Date();
  const name = firstName(session.data?.user.name);
  const [plainGreeting, namedGreeting] = GREETING[dayPart(now.getHours())];
  const greeting = name ? t(namedGreeting, { name }) : t(plainGreeting);
  return (
    <DashboardHeader
      crumbsLabel={t("build.breadcrumb.label")}
      title={greeting}
      description={
        loading ? (
          " "
        ) : (
          <>
            <bdi dir="auto">{workspaceName}</bdi> · {t("agentsHome.summary.agents", { count: agentCount })} ·{" "}
            {t("agentsHome.summary.live", { count: live })}
          </>
        )
      }
      actions={
        <>
          {showSearch ? (
            <HeaderSearch label={t("agentsHome.search")} value={query} onChange={onQuery} icon={<Search />} />
          ) : null}
          {canCreate || canInvite ? (
            <SegmentedActions label={t("agentsHome.workspaceActions")}>
              {canInvite ? (
                <Link to="/w/$workspaceId/settings/members" params={{ workspaceId }} className={SEGMENT_ITEM}>
                  <UserPlus />
                  {t("agentsHome.invite")}
                </Link>
              ) : null}
              {canCreate ? (
                <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={SEGMENT_ITEM} data-primary="">
                  <Plus />
                  {t("agentsHome.newAgent")}
                </Link>
              ) : null}
            </SegmentedActions>
          ) : null}
          <DateChip date={now} locale={locale} />
        </>
      }
    />
  );
}
