// Recent workspace activity from the audit log, with who did it and when.
import { BRAND } from "@wakeel/config/brand";
import type { AuditEntryResponse } from "@wakeel/contracts/browser";
import { Card, Monogram, Skeleton } from "@wakeel/ui";
import { ApiError } from "@wakeel/web/api";
import { History } from "lucide-react";
import { useMembers } from "../../api/queries";
import { useLocale } from "../../i18n";
import { type AgentListItem, useRecentActivity } from "../api";
import { ago, describeActivity } from "../home-model";

export function ActivityCard({ workspaceId, agents }: { workspaceId: string; agents: AgentListItem[] }) {
  const { t, locale } = useLocale();
  const activity = useRecentActivity(workspaceId);
  const members = useMembers(workspaceId);
  const refused = activity.error instanceof ApiError && activity.error.problem.status === 403;
  const nameOf = (entry: AuditEntryResponse) =>
    members.data?.find((m) => m.userId === entry.actor.id)?.name ??
    (entry.actor.type === "api_key"
      ? t("agentsHome.activity.apiKey")
      : entry.actor.type === "system"
        ? BRAND.name
        : t("agentsHome.activity.someone"));
  const names = { agent: (id: string) => agents.find((a) => a.botId === id)?.name };
  return (
    <Card title={t("agentsHome.activity.title")} icon={<History />} busy={activity.isPending}>
      {refused ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.refused")}</p>
      ) : activity.isPending ? (
        <div className="flex flex-col gap-6" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-4">
              <Skeleton className="size-tile rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3 w-10" />
                <Skeleton className="h-3 w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : activity.isError ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.failed")}</p>
      ) : (activity.data ?? []).length === 0 ? (
        <p className="text-body text-tertiary">{t("agentsHome.activity.empty")}</p>
      ) : (
        <ol className="flex flex-col gap-6">
          {(activity.data ?? []).slice(0, 6).map((entry) => {
            const who = nameOf(entry);
            return (
              <li key={entry.id} className="flex gap-4">
                <Monogram name={who} shape="round" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p dir="auto" className="text-body text-primary">
                    <span className="font-medium">{who}</span> {describeActivity(entry, names, t)}
                  </p>
                  <span dir="auto" className="text-small text-tertiary">
                    {ago(entry.at, locale)}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
