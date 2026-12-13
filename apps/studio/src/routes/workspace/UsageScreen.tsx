import { ChartLineUp, ChatsCircle, Flask, Lightning } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { UsageOverview } from "@wakeel/contracts/browser";
import {
  Card,
  type ChartDay,
  EmptyState,
  LineChart,
  SEGMENT_ITEM,
  Skeleton,
  StatCard,
  Table,
  Td,
  THead,
  Th,
  Tr,
  WidgetGrid,
} from "@wakeel/ui";
import { useMemo, useState } from "react";
import { api } from "../../api/client";
import { useBots, useWorkspace } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

/** Up to this many days, the chart shows days; longer ranges show weeks, so its pills stay readable. */
export const DAILY_POINTS_MAX = 14;

/**
 * Chart points: one per day for short ranges, one per week (ending today) for longer ones. Days are
 * read at noon UTC so no time zone moves a day across midnight. Live conversations only.
 */
export function usageDays(usage: UsageOverview | undefined, locale: string): ChartDay[] {
  if (!usage) return [];
  const short = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  if (usage.days.length <= DAILY_POINTS_MAX)
    return usage.days.map((d) => ({
      label: short.format(noon(d.day)),
      title: long.format(noon(d.day)),
      value: d.live.conversations,
    }));
  const weeks: ChartDay[] = [];
  for (let end = usage.days.length; end > 0; end -= 7) {
    const week = usage.days.slice(Math.max(0, end - 7), end);
    const first = week[0];
    const last = week.at(-1);
    if (!first || !last) continue;
    weeks.unshift({
      label: short.format(noon(first.day)),
      title: `${long.format(noon(first.day))} – ${long.format(noon(last.day))}`,
      value: week.reduce((n, d) => n + d.live.conversations, 0),
    });
  }
  return weeks;
}

/**
 * Usage (ADR-099 §6): the workspace's live conversations and model tokens over 7, 30 or 90 days,
 * with test traffic (the emulator and evals) beside it and never added to it, and each agent's
 * share. Owners and admins only (`usage.read`, enforced by the API).
 */
export function UsageScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { locale } = useLocale();
  const allowed = useWorkspace(workspaceId).data?.permissions.includes("usage.read");
  const bots = useBots(workspaceId);
  const [range, setRange] = useState<Range>(30);
  const usage = useQuery({
    queryKey: ["workspace", workspaceId, "usage", range],
    enabled: allowed === true,
    queryFn: async () => UsageOverview.parse(await api("GET", `/v1/workspaces/${workspaceId}/usage?days=${range}`)),
  });
  const totals = useMemo(() => {
    const days = usage.data?.days ?? [];
    return {
      conversations: days.reduce((n, d) => n + d.live.conversations, 0),
      liveTokens: days.reduce((n, d) => n + d.live.llmTokens, 0),
      testTokens: days.reduce((n, d) => n + d.test.llmTokens, 0),
    };
  }, [usage.data]);
  const chart = useMemo(() => usageDays(usage.data, locale), [usage.data, locale]);
  const names = useMemo(() => new Map((bots.data ?? []).map((b) => [b.id, b.name])), [bots.data]);
  const loading = allowed === undefined || usage.isPending;
  const number = (n: number) => n.toLocaleString(locale);

  return (
    <AppShell bar={false} workspaceId={workspaceId}>
      <Page>
        <PageHeader
          title={t("usage.title")}
          description={t("usage.description")}
          actions={
            <fieldset className="wk-segments m-0" aria-label={t("usage.range")}>
              {RANGES.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={SEGMENT_ITEM}
                  aria-pressed={range === r}
                  onClick={() => setRange(r)}
                >
                  {t(`usage.range.${r}` as MessageKey)}
                </button>
              ))}
            </fieldset>
          }
        />
        {allowed === false ? (
          <div className="wk-dashboard-table">
            <EmptyState title={t("usage.forbidden")} />
          </div>
        ) : usage.error ? (
          <ProblemBanner error={usage.error} />
        ) : (
          <div className="flex flex-col gap-7">
            <WidgetGrid>
              <StatCard
                icon={<ChatsCircle />}
                value={totals.conversations}
                caption={t("usage.liveConversations")}
                loading={loading}
                locale={locale}
              />
              <StatCard
                icon={<Lightning />}
                value={totals.liveTokens}
                caption={t("usage.liveTokens")}
                tone="ink"
                loading={loading}
                locale={locale}
              />
              <StatCard
                icon={<Flask />}
                value={totals.testTokens}
                caption={t("usage.testTokens")}
                tone="neutral"
                loading={loading}
                locale={locale}
              />
            </WidgetGrid>
            <Card title={t("usage.chartTitle")} icon={<ChartLineUp />} busy={loading}>
              {loading ? (
                <Skeleton className="h-chart w-full" />
              ) : totals.conversations === 0 && totals.liveTokens === 0 ? (
                <EmptyState title={t("usage.empty.title")} detail={t("usage.empty.detail")} />
              ) : (
                <LineChart
                  days={chart}
                  label={t("usage.chart", { range: t(`usage.range.${range}` as MessageKey) })}
                  valueName={t("usage.chartValue")}
                  locale={locale}
                />
              )}
            </Card>
            {!loading && (usage.data?.agents.length ?? 0) > 0 ? (
              <Card title={t("usage.byAgent")} flush>
                <Table label={t("usage.byAgent")}>
                  <THead>
                    <tr>
                      <Th>{t("usage.col.agent")}</Th>
                      <Th>{t("usage.col.conversations")}</Th>
                      <Th>{t("usage.col.tokens")}</Th>
                    </tr>
                  </THead>
                  <tbody>
                    {usage.data?.agents.map((a) => (
                      <Tr key={a.botId}>
                        <Td>
                          <span dir="auto">{names.get(a.botId) ?? t("usage.removedAgent")}</span>
                        </Td>
                        <Td>
                          <span className="tabular-nums">{number(a.conversations)}</span>
                        </Td>
                        <Td>
                          <span className="tabular-nums">{number(a.llmTokens)}</span>
                        </Td>
                      </Tr>
                    ))}
                  </tbody>
                </Table>
              </Card>
            ) : null}
          </div>
        )}
      </Page>
    </AppShell>
  );
}
