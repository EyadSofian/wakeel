import { Card, FeatureCard, formatBytes, formatStat, ProgressRow, Skeleton } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { Gauge } from "lucide-react";
import { usePublicPlans, useQuota } from "../../api/queries";
import { useLocale } from "../../i18n";
import { planSummary } from "../home-model";

/** Plan usage from the quota endpoint (ADR-085): what is used against what the plan allows. */
export function PlanCards({ workspaceId }: { workspaceId: string }) {
  const { t } = useLocale();
  const quota = useQuota(workspaceId);
  const plans = usePublicPlans();
  const plan = planSummary(quota.data, plans.data, t);
  const missing = quota.error instanceof ApiError && [403, 404].includes(quota.error.problem.status);
  if (missing) return null;
  return (
    <div className="flex min-w-0 flex-col gap-7">
      <FeatureCard
        loading={quota.isPending}
        title={plan?.title ?? ""}
        detail={plan?.detail ?? (quota.isError ? t("agentsHome.plan.failed") : "")}
        chips={plan?.chips ?? []}
      />
      <Card title={t("agentsHome.usage.title")} icon={<Gauge />} busy={quota.isPending}>
        <UsageRows workspaceId={workspaceId} />
      </Card>
    </div>
  );
}

/** What the plan allows and how much of it is used, a bar each. Nothing for a role that may not read it. */
export function UsageRows({ workspaceId }: { workspaceId: string }) {
  const { t, locale } = useLocale();
  const quota = useQuota(workspaceId);
  const limits = quota.data?.limits;
  const used = quota.data?.used;
  const stat = (n: number) => formatStat(n, locale);
  const describe = (u: string, l: string | null) =>
    l === null ? t("agentsHome.usage.noLimit", { used: u }) : t("agentsHome.usage.of", { used: u, limit: l });
  return (
    <>
      {quota.isPending ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : !used ? (
        <p className="text-body text-tertiary">{t("agentsHome.usage.failed")}</p>
      ) : (
        <>
          <ProgressRow
            label={t("agentsHome.usage.turns")}
            used={used.turnsPerMonth}
            limit={limits?.turnsPerMonth ?? null}
            format={stat}
            describe={describe}
          />
          <ProgressRow
            label={t("agentsHome.usage.agents")}
            used={used.agents}
            limit={limits ? limits.agents : null}
            format={stat}
            describe={describe}
          />
          <ProgressRow
            label={t("agentsHome.usage.members")}
            used={used.members}
            limit={limits?.members ?? null}
            format={stat}
            describe={describe}
          />
          <ProgressRow
            label={t("agentsHome.usage.storage")}
            used={used.storageBytes}
            limit={limits?.storageBytes ?? null}
            format={(n) => formatBytes(n, locale)}
            describe={describe}
          />
        </>
      )}
    </>
  );
}
