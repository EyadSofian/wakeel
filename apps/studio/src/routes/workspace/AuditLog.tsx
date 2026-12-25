import { useInfiniteQuery } from "@tanstack/react-query";
import { AuditEntryResponse } from "@wakeel/contracts/browser";
import { Button, EmptyState, Select, Skeleton } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { Bot, KeyRound, Lock, type LucideIcon, PlugZap, ScrollText, Settings, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { z } from "zod";
import { describeActivity } from "../../agents/home-model";
import { useBots, useMembers, useWorkspace } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { useSettingsT } from "../../i18n/settings-copy";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AUDIT_FILTERS, type AuditFilter, auditKind, auditParams, byDay, daysAgo } from "./audit-model";
import { SetCard } from "./parts";
import { SettingsLayout } from "./SettingsLayout";

const AuditPage = z.object({ data: z.array(AuditEntryResponse), nextCursor: z.string().nullable() });

/** What each kind of change is drawn as. */
const KIND: Record<Exclude<AuditFilter, "all">, LucideIcon> = {
  agents: Bot,
  people: Users,
  keys: KeyRound,
  secrets: Lock,
  connections: PlugZap,
  workspace: Settings,
};

/**
 * Settings → Audit log (ADR-099 §5): every recorded change in the workspace, newest first, filtered
 * by kind of change and by person on the server, 50 at a time. Owners and admins only
 * (`audit.read`); the API enforces it, the tab is hidden for everyone else.
 */
export function AuditLog({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const s = useSettingsT();
  const { locale, formatDate } = useLocale();
  const allowed = useWorkspace(workspaceId).data?.permissions.includes("audit.read");
  const members = useMembers(workspaceId);
  const bots = useBots(workspaceId);
  const [filter, setFilter] = useState<AuditFilter>("all");
  const [actor, setActor] = useState<string | undefined>(undefined);
  const log = useInfiniteQuery({
    queryKey: ["workspace", workspaceId, "audit", filter, actor ?? ""],
    enabled: allowed === true,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      AuditPage.parse(
        await api("GET", `/v1/workspaces/${workspaceId}/audit-log?${auditParams(filter, actor, pageParam)}`),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = useMemo(() => log.data?.pages.flatMap((p) => p.data) ?? [], [log.data]);
  const people = useMemo(() => new Map((members.data ?? []).map((m) => [m.userId, m.name || m.email])), [members.data]);
  const agents = useMemo(() => new Map((bots.data ?? []).map((b) => [b.id, b.name])), [bots.data]);
  const time = useMemo(() => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }), [locale]);
  const narrowed = filter !== "all" || actor !== undefined;

  const who = (entry: z.infer<typeof AuditEntryResponse>) =>
    entry.actor.type === "system"
      ? t("audit.actor.system")
      : entry.actor.type === "api_key"
        ? t("audit.actor.apiKey")
        : (people.get(entry.actor.id ?? "") ?? t("audit.actor.unknown"));

  const dayName = (day: Date) => {
    const ago = daysAgo(day, new Date());
    if (ago === 0) return s("audit.today");
    if (ago === 1) return s("audit.yesterday");
    return formatDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  };

  return (
    <SettingsLayout workspaceId={workspaceId} tab="audit">
      {allowed === false ? (
        <div className="wk-dashboard-table">
          <EmptyState title={t("audit.forbidden")} />
        </div>
      ) : log.error ? (
        <ProblemBanner error={log.error} />
      ) : (
        <SetCard
          title={s("audit.card")}
          about={t("audit.description")}
          icon={<ScrollText />}
          flush
          busy={log.isPending}
          actions={
            <div className="wk-set__filters">
              <Select
                aria-label={t("audit.filter")}
                value={filter}
                onChange={(e) => setFilter(e.target.value as AuditFilter)}
              >
                {AUDIT_FILTERS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {t(f.label)}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={t("audit.person")}
                value={actor ?? ""}
                onChange={(e) => setActor(e.target.value || undefined)}
              >
                <option value="">{t("audit.person.all")}</option>
                {(members.data ?? []).map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name || m.email}
                  </option>
                ))}
              </Select>
            </div>
          }
        >
          {log.isPending ? (
            <div aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="wk-log__row wk-draws">
                  <Skeleton className="size-tile" />
                  <Skeleton className="h-4 w-widget-min" />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <EmptyState
              title={t(narrowed ? "audit.empty.filteredTitle" : "audit.empty.title")}
              detail={t(narrowed ? "audit.empty.filteredDetail" : "audit.empty.detail")}
            />
          ) : (
            <ol className="wk-log" aria-label={t("audit.table")}>
              {byDay(rows).map(({ day, entries }) => (
                <li key={entries[0]?.id}>
                  <h3 className="wk-log__day">{dayName(day)}</h3>
                  <ul>
                    {entries.map((entry) => {
                      const Glyph = KIND[auditKind(entry.action)];
                      const at = new Date(entry.at);
                      return (
                        <li key={entry.id} className="wk-log__row wk-draws">
                          <Glyph aria-hidden="true" />
                          <div className="wk-log__text">
                            <p dir="auto" className="wk-log__what">
                              {describeActivity(entry, { agent: (id) => agents.get(id) }, t)}
                            </p>
                            <span className="wk-who__line">
                              <bdi>{who(entry)}</bdi>
                            </span>
                          </div>
                          <time dateTime={at.toISOString()}>{time.format(at)}</time>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          )}
          {log.hasNextPage ? (
            <div className="wk-set__foot justify-center">
              <Button onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>
                {log.isFetchingNextPage ? t("audit.loadingMore") : t("audit.more")}
              </Button>
            </div>
          ) : null}
        </SetCard>
      )}
    </SettingsLayout>
  );
}
