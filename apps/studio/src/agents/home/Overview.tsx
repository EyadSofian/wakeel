// The overview shelf: this week's stat cards, the messages chart, the plan, the agents table and activity.
import { Card, EmptyState, LineChart, Skeleton, StatCard, WidgetGrid } from "@wakeel/ui";
import { Bot, CircleAlert, MessagesSquare } from "lucide-react";
import type { ReactNode } from "react";
import { useLocale } from "../../i18n";
import type { AgentListItem, useAgentActivity } from "../api";
import { changeLabel, weekStat, workspaceDays, workspaceTotals } from "../home-model";
import { ActivityCard } from "./ActivityCard";
import { AgentsTable, TableSkeleton } from "./AgentsTable";
import { PlanCards } from "./PlanCards";

export function Overview({
  workspaceId,
  all,
  list,
  live,
  activity,
  loading,
  query,
  canCreate,
  canManage,
  sortButton,
  newAgent,
}: {
  workspaceId: string;
  /** Every agent, before the search. */
  all: AgentListItem[];
  /** The agents that match the search, sorted. */
  list: AgentListItem[];
  /** How many agents are live. */
  live: number;
  activity: ReturnType<typeof useAgentActivity>;
  loading: boolean;
  query: string;
  canCreate: boolean;
  canManage: boolean;
  sortButton: ReactNode;
  newAgent: ReactNode;
}) {
  const { t, locale } = useLocale();
  const messages = weekStat(workspaceTotals(activity.data, "messages"));
  const errors = weekStat(workspaceTotals(activity.data, "errors"));
  const days = workspaceDays(activity.data, locale);
  const statsLoading = loading || activity.isPending;
  return (
    <>
      <WidgetGrid>
        <StatCard
          icon={<MessagesSquare />}
          tone="ink"
          value={messages.total}
          locale={locale}
          caption={t("agentsHome.stat.messages")}
          trend={{
            label: changeLabel(messages, t, locale),
            good: messages.change === null ? null : messages.change >= 0,
          }}
          loading={statsLoading}
        />
        <StatCard
          icon={<CircleAlert />}
          tone="neutral"
          value={errors.total}
          locale={locale}
          caption={t("agentsHome.stat.errors")}
          trend={{
            label:
              errors.total === 0 && errors.change === null
                ? t("agentsHome.stat.noErrors")
                : changeLabel(errors, t, locale),
            good: errors.change === null ? null : errors.change <= 0,
          }}
          loading={statsLoading}
        />
        <StatCard
          icon={<Bot />}
          tone="highlight"
          value={live}
          locale={locale}
          caption={t("agentsHome.stat.live", { count: live })}
          trend={{ label: t("agentsHome.stat.drafts", { count: all.length - live }), good: null }}
          loading={loading}
        />
        {canCreate ? newAgent : null}
      </WidgetGrid>

      <WidgetGrid variant="split">
        <Card title={t("agentsHome.chart.title")} icon={<MessagesSquare />} busy={activity.isPending}>
          {activity.isPending ? (
            <Skeleton className="h-chart w-full" />
          ) : activity.isError ? (
            <p className="text-body text-tertiary">{t("agentsHome.chart.failed")}</p>
          ) : days.every((d) => d.value === 0) ? (
            <EmptyState title={t("agentsHome.chart.empty.title")} detail={t("agentsHome.chart.empty.detail")} />
          ) : (
            <LineChart
              label={t("agentsHome.chart.label")}
              valueName={t("agentsHome.chart.value")}
              statusName={t("agentsHome.chart.status")}
              days={days}
              locale={locale}
            />
          )}
        </Card>
        <PlanCards workspaceId={workspaceId} />
      </WidgetGrid>

      <WidgetGrid variant="split">
        <Card
          flush
          title={
            <>
              {t("agentsHome.agents.title")}{" "}
              <span className="font-normal text-tertiary">{t("agentsHome.agents.lastWeek")}</span>
            </>
          }
          icon={<Bot />}
          actions={sortButton}
        >
          {loading ? (
            <TableSkeleton />
          ) : all.length === 0 ? (
            <EmptyState
              title={t("agentsHome.agents.empty.title")}
              detail={t(canCreate ? "agentsHome.agents.empty.canCreate" : "agentsHome.agents.empty.cannotCreate")}
            />
          ) : list.length === 0 ? (
            <p dir="auto" className="px-8 py-9 text-center text-body text-tertiary">
              {t("agentsHome.noMatch", { query })}
            </p>
          ) : (
            <AgentsTable list={list} workspaceId={workspaceId} activity={activity.data} canManage={canManage} />
          )}
        </Card>
        <ActivityCard workspaceId={workspaceId} agents={all} />
      </WidgetGrid>
    </>
  );
}
