import { useInfiniteQuery } from "@tanstack/react-query";
import { AuditEntryResponse } from "@wakeel/contracts/browser";
import { Button, EmptyState, Field, Select, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useMemo, useState } from "react";
import { z } from "zod";
import { describeActivity } from "../../agents/home-model";
import { api } from "../../api/client";
import { useBots, useMembers, useWorkspace } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AUDIT_FILTERS, type AuditFilter, auditParams } from "./audit-model";
import { SettingsLayout } from "./SettingsLayout";

const AuditPage = z.object({ data: z.array(AuditEntryResponse), nextCursor: z.string().nullable() });

/**
 * Settings → Audit log (ADR-099 §5): every recorded change in the workspace, newest first, filtered
 * by kind of change and by person on the server, 50 at a time. Owners and admins only
 * (`audit.read`); the API enforces it, the tab is hidden for everyone else.
 */
export function AuditLog({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { locale } = useLocale();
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
  const when = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
    [locale],
  );
  const narrowed = filter !== "all" || actor !== undefined;

  const who = (entry: z.infer<typeof AuditEntryResponse>) =>
    entry.actor.type === "system"
      ? t("audit.actor.system")
      : entry.actor.type === "api_key"
        ? t("audit.actor.apiKey")
        : (people.get(entry.actor.id ?? "") ?? t("audit.actor.unknown"));

  return (
    <SettingsLayout workspaceId={workspaceId} tab="audit">
      {allowed === false ? (
        <div className="wk-dashboard-table">
          <EmptyState title={t("audit.forbidden")} />
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <p className="text-body text-secondary">{t("audit.description")}</p>
          <div className="flex flex-wrap items-end gap-4">
            <Field label={t("audit.filter")}>
              {(c) => (
                <Select {...c} value={filter} onChange={(e) => setFilter(e.target.value as AuditFilter)}>
                  {AUDIT_FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>
                      {t(f.label)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="w-picker max-w-full">
              <Field label={t("audit.person")}>
                {(c) => (
                  <Select {...c} value={actor ?? ""} onChange={(e) => setActor(e.target.value || undefined)}>
                    <option value="">{t("audit.person.all")}</option>
                    {(members.data ?? []).map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name || m.email}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
          </div>
          {log.error ? (
            <ProblemBanner error={log.error} />
          ) : !log.isPending && rows.length === 0 ? (
            <div className="wk-dashboard-table">
              <EmptyState
                title={t(narrowed ? "audit.empty.filteredTitle" : "audit.empty.title")}
                detail={t(narrowed ? "audit.empty.filteredDetail" : "audit.empty.detail")}
              />
            </div>
          ) : (
            <div className="wk-dashboard-table">
              <Table label={t("audit.table")}>
                <THead>
                  <tr>
                    <Th>{t("audit.col.when")}</Th>
                    <Th>{t("audit.col.who")}</Th>
                    <Th>{t("audit.col.what")}</Th>
                  </tr>
                </THead>
                <tbody>
                  {log.isPending
                    ? [0, 1, 2, 3].map((i) => (
                        <Tr key={i} aria-hidden="true">
                          {[0, 1, 2].map((j) => (
                            <Td key={j}>
                              <Skeleton className="h-3 w-11" />
                            </Td>
                          ))}
                        </Tr>
                      ))
                    : rows.map((entry) => (
                        <Tr key={entry.id}>
                          <Td>
                            <span className="whitespace-nowrap tabular-nums">{when.format(new Date(entry.at))}</span>
                          </Td>
                          <Td>
                            <span dir="auto">{who(entry)}</span>
                          </Td>
                          <Td>
                            <span className="flex flex-col">
                              <span dir="auto" className="text-body text-primary">
                                {describeActivity(entry, { agent: (id) => agents.get(id) }, t)}
                              </span>
                              <code dir="ltr" className="font-mono text-small text-tertiary">
                                {entry.action}
                              </code>
                            </span>
                          </Td>
                        </Tr>
                      ))}
                </tbody>
              </Table>
              {log.hasNextPage ? (
                <div className="flex justify-center p-5">
                  <Button onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>
                    {log.isFetchingNextPage ? t("audit.loadingMore") : t("audit.more")}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}
    </SettingsLayout>
  );
}
