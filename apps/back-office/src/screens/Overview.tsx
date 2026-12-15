import { Link } from "@tanstack/react-router";
import type { PlatformActivity } from "@wakeel/contracts/browser";
import {
  Card,
  type ChartDay,
  DateChip,
  dayPart,
  EmptyState,
  LineChart,
  ProgressRow,
  Skeleton,
  StatCard,
  Table,
  Td,
  THead,
  Th,
  Tr,
  WidgetGrid,
} from "@wakeel/ui";
import {
  BadgeCheck,
  Building2,
  CreditCard,
  FlaskConical,
  Layers,
  ScrollText,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { useAudit, useMe, useOverview, useOverviewActivity } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { ErrorState, ScreenHeader } from "../shell/States";
import { usePlanLabel } from "./subscriptions/parts";

/**
 * Overview: the operator dashboard (ADR-092). A greeting, one stat card per platform count, sign-ups
 * per day, workspaces per plan, and the latest administrative actions for a role that may read them.
 *
 * Counts only. Every figure comes from platform tables (`users`, `workspaces`, the admin tables)
 * and never opens a tenant transaction, so this page cannot show one customer's content to another
 * — and says so, because an administrator should know what they are and are not looking at.
 */

/** The last `n` days of the activity series as chart days, labelled in the page's locale. */
export function signupDays(activity: PlatformActivity | undefined, locale: string, n = 7): ChartDay[] {
  if (!activity) return [];
  const short = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const from = Math.max(0, activity.days.length - n);
  return activity.days.slice(from).map((day, j) => {
    const date = new Date(`${day}T12:00:00Z`);
    return {
      label: short.format(date),
      title: long.format(date),
      value: activity.signups[from + j] ?? 0,
      second: activity.workspaces[from + j] ?? 0,
    };
  });
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

export function Overview() {
  const t = useT();
  const { locale, formatNumber, formatDate } = useLocale();
  const overview = useOverview();
  const activity = useOverviewActivity();
  const me = useMe();
  const planName = usePlanLabel();
  const canAudit = me.data?.permissions.includes("audit.read") ?? false;
  const audit = useAudit({}, undefined, canAudit);
  const now = new Date();
  const name = me.data?.user?.name.trim().split(/\s+/)[0] ?? "";
  const part = dayPart(now.getHours());
  const greeting = name ? t(`overview.greeting.${part}`, { name }) : t(`overview.greetingPlain.${part}`);

  const tiles: { label: string; value: number | undefined; icon: ReactNode; tone: "accent" | "ink" | "neutral" }[] = [
    { label: t("overview.users"), value: overview.data?.users, icon: <Users />, tone: "ink" },
    { label: t("overview.verifiedUsers"), value: overview.data?.verifiedUsers, icon: <BadgeCheck />, tone: "accent" },
    { label: t("overview.workspaces"), value: overview.data?.workspaces, icon: <Building2 />, tone: "accent" },
    { label: t("overview.activeTrials"), value: overview.data?.activeTrials, icon: <FlaskConical />, tone: "neutral" },
    {
      label: t("overview.paidSubscriptions"),
      value: overview.data?.paidSubscriptions,
      icon: <CreditCard />,
      tone: "accent",
    },
    { label: t("overview.admins"), value: overview.data?.admins, icon: <ShieldCheck />, tone: "neutral" },
  ];
  const days = signupDays(activity.data, locale);
  const week = activity.data
    ? { signups: sum(activity.data.signups.slice(-7)), workspaces: sum(activity.data.workspaces.slice(-7)) }
    : undefined;
  const totalWorkspaces = sum(activity.data?.plans.map((p) => p.workspaces) ?? []);

  return (
    <>
      <ScreenHeader
        title={greeting}
        subtitle={t("overview.subtitle")}
        action={<DateChip date={now} locale={locale} />}
      />
      {overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : (
        <div className="bo-overview-stats">
          <WidgetGrid>
            {tiles.map((tile) => (
              <StatCard
                key={tile.label}
                icon={tile.icon}
                tone={tile.tone}
                value={tile.value ?? 0}
                caption={tile.label}
                loading={overview.isPending}
                locale={locale}
              />
            ))}
          </WidgetGrid>
        </div>
      )}

      {overview.isError ? null : activity.isError ? (
        <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />
      ) : (
        <WidgetGrid variant="split">
          <Card
            title={t("overview.signups")}
            icon={<UserPlus />}
            busy={activity.isPending}
            actions={
              week ? (
                <span className="text-small text-tertiary" dir="auto">
                  {t("overview.weekTotals", {
                    signups: formatNumber(week.signups),
                    workspaces: formatNumber(week.workspaces),
                  })}
                </span>
              ) : undefined
            }
          >
            {activity.isPending ? (
              <Skeleton className="h-chart w-full" />
            ) : days.every((d) => d.value === 0 && !d.second) ? (
              <EmptyState title={t("overview.noSignups")} />
            ) : (
              <LineChart
                label={t("overview.signupsChart")}
                valueName={t("overview.signups")}
                secondName={t("overview.newWorkspaces")}
                days={days}
                locale={locale}
              />
            )}
          </Card>
          <Card title={t("overview.byPlan")} icon={<Layers />} busy={activity.isPending}>
            {activity.isPending ? (
              <div className="flex flex-col gap-6" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-6 w-full" />
                ))}
              </div>
            ) : totalWorkspaces === 0 ? (
              <EmptyState title={t("state.empty")} />
            ) : (
              activity.data?.plans.map((p) => (
                <ProgressRow
                  key={p.planKey}
                  label={planName(p.planKey)}
                  used={p.workspaces}
                  limit={totalWorkspaces}
                  status={false}
                  format={(n) => formatNumber(n)}
                  describe={(used) =>
                    t("overview.planShare", {
                      count: used,
                      percent: formatNumber(Math.round((p.workspaces / totalWorkspaces) * 100)),
                    })
                  }
                />
              ))
            )}
          </Card>
        </WidgetGrid>
      )}

      {canAudit && !overview.isError ? (
        <Card
          flush
          title={t("overview.latestAudit")}
          icon={<ScrollText />}
          busy={audit.isPending}
          actions={
            <Link to="/audit" className="wk-tool-button">
              {t("overview.openAudit")}
            </Link>
          }
        >
          {audit.isPending ? (
            <div className="flex flex-col gap-5 px-8 pb-8" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-4 w-full" />
              ))}
            </div>
          ) : audit.isError ? (
            <div className="px-8 pb-8">
              <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
            </div>
          ) : audit.data.entries.length === 0 ? (
            <EmptyState title={t("state.empty")} />
          ) : (
            <Table label={t("overview.latestAudit")}>
              <THead>
                <Tr>
                  <Th>{t("audit.when")}</Th>
                  <Th>{t("audit.action")}</Th>
                  <Th>{t("audit.permission")}</Th>
                  <Th>{t("audit.target")}</Th>
                </Tr>
              </THead>
              <tbody>
                {audit.data.entries.slice(0, 5).map((e) => (
                  <Tr key={e.id}>
                    <Td className="tabular-nums">
                      {formatDate(e.createdAt, { dateStyle: "medium", timeStyle: "short" })}
                    </Td>
                    <Td dir="auto">{e.action}</Td>
                    <Td dir="auto">{e.permission}</Td>
                    <Td dir="auto">
                      {e.targetType}
                      {e.targetId === null ? "" : ` · ${e.targetId}`}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      ) : null}

      <p className="text-small text-tertiary" dir="auto">
        {t("overview.countsOnly")}
      </p>
    </>
  );
}
