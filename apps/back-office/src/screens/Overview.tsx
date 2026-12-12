import { DateChip, dayPart, StatCard, WidgetGrid } from "@wakeel/ui";
import { BadgeCheck, Building2, FlaskConical, ShieldCheck, Users } from "lucide-react";
import type { ReactNode } from "react";
import { useMe, useOverview } from "../api/queries";
import { useLocale, useT } from "../i18n";
import { ErrorState, ScreenHeader } from "../shell/States";

/**
 * Overview: the figures an administrator wants before they want anything else (ADR-092 operator
 * dashboard: a greeting, then one stat card per count).
 *
 * Counts only. The query behind it reads `count(*)` from platform tables and never opens a tenant
 * transaction, so this page cannot show one customer's content to another — and says so, because
 * an administrator should know what they are and are not looking at.
 */
export function Overview() {
  const t = useT();
  const { locale } = useLocale();
  const overview = useOverview();
  const me = useMe();
  const now = new Date();
  const name = me.data?.user?.name.trim().split(/\s+/)[0] ?? "";
  const part = dayPart(now.getHours());
  const greeting = name ? t(`overview.greeting.${part}`, { name }) : t(`overview.greetingPlain.${part}`);

  const tiles: { label: string; value: number | undefined; icon: ReactNode; tone: "accent" | "ink" | "neutral" }[] = [
    { label: t("overview.users"), value: overview.data?.users, icon: <Users />, tone: "ink" },
    { label: t("overview.verifiedUsers"), value: overview.data?.verifiedUsers, icon: <BadgeCheck />, tone: "accent" },
    { label: t("overview.workspaces"), value: overview.data?.workspaces, icon: <Building2 />, tone: "accent" },
    { label: t("overview.activeTrials"), value: overview.data?.activeTrials, icon: <FlaskConical />, tone: "neutral" },
    { label: t("overview.admins"), value: overview.data?.admins, icon: <ShieldCheck />, tone: "neutral" },
  ];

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
        <>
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
          <p className="text-small text-tertiary" dir="auto">
            {t("overview.countsOnly")}
          </p>
        </>
      )}
    </>
  );
}
