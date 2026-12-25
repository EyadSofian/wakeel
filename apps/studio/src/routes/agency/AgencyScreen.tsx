import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AgencyClientSummary, AgencyMemberSummary, type AgencySummary } from "@wakeel/contracts/browser";
import { Button, Card, EmptyState, Field, Input, Skeleton, StatCard, tabClasses, WidgetGrid } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { Activity, Building2, Users } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { keys, useAgencies, useQuota } from "../../api/queries";
import { useLocale } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { Clients } from "./Clients";
import { useAgencyT } from "./copy";
import { agencyKeys, YOU_ARE } from "./model";
import { Team } from "./Team";

/**
 * The agency dashboard (ADR-085 phase 4): an agency's clients and team in one place. Every number
 * is the API's; access to a client is a real membership the server provisions, so "Open" simply
 * goes to that client's workspace.
 */

export function AgencyScreen({ workspaceId }: { workspaceId: string }) {
  const t = useAgencyT();
  const agencies = useAgencies();
  const quota = useQuota(workspaceId);
  // The agency this workspace is home to, or else the first agency the person belongs to.
  const agency = agencies.data?.find((a) => a.homeWorkspaceId === workspaceId) ?? agencies.data?.at(0) ?? undefined;
  return (
    <AppShell bar={false} active="Agency" workspaceId={workspaceId}>
      <Page>
        {agencies.isError ? (
          <ProblemBanner error={agencies.error} />
        ) : agencies.isPending || quota.isPending ? (
          <div role="status" aria-label={t("agency.loading")}>
            <Skeleton className="h-control-lg w-full" />
          </div>
        ) : agency ? (
          <Dashboard agency={agency} />
        ) : (
          <OpenAgency workspaceId={workspaceId} onAgencyPlan={quota.data?.planKey === "agency"} />
        )}
      </Page>
    </AppShell>
  );
}

function OpenAgency({ workspaceId, onAgencyPlan }: { workspaceId: string; onAgencyPlan: boolean }) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const open = useMutation({
    mutationFn: () => api("POST", `/v1/workspaces/${workspaceId}/agency`, { name }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.agencies }),
  });
  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("agency.title")} description={t("agency.open.description")} />
      {onAgencyPlan ? (
        <form
          className="flex max-w-chat-column flex-col gap-5 rounded-xl border border-hairline bg-surface p-8"
          onSubmit={(e) => {
            e.preventDefault();
            open.mutate();
          }}
        >
          {open.isError ? <ProblemBanner error={open.error} /> : null}
          <Field label={t("agency.open.name")}>
            {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}
          </Field>
          <div>
            <Button type="submit" variant="primary" disabled={!name.trim() || open.isPending}>
              {t("agency.open.submit")}
            </Button>
          </div>
        </form>
      ) : (
        <Card>
          <EmptyState title={t("agency.plan.title")} detail={t("agency.plan.detail")} />
        </Card>
      )}
    </div>
  );
}

function Dashboard({ agency }: { agency: AgencySummary }) {
  const t = useAgencyT();
  const { formatNumber } = useLocale();
  const [tab, setTab] = useState<"clients" | "team">("clients");
  const manages = agency.permissions.includes("clients.manage");
  const team = agency.permissions.includes("members.manage");
  const clients = useQuery({
    queryKey: agencyKeys.clients(agency.id),
    queryFn: async () =>
      z.object({ data: z.array(AgencyClientSummary) }).parse(await api("GET", `/v1/agencies/${agency.id}/clients`))
        .data,
  });
  const members = useQuery({
    queryKey: agencyKeys.members(agency.id),
    enabled: team,
    queryFn: async () =>
      z.object({ data: z.array(AgencyMemberSummary) }).parse(await api("GET", `/v1/agencies/${agency.id}/members`))
        .data,
  });
  const quota = useQuota(agency.homeWorkspaceId);
  const cap = quota.data?.limits?.clientWorkspaces;
  const rows = clients.data ?? [];
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        crumbs={[t("agency.title")]}
        title={<span dir="auto">{agency.name}</span>}
        description={t(YOU_ARE[agency.role])}
      />
      <WidgetGrid>
        <StatCard
          icon={<Building2 />}
          tone="ink"
          value={rows.length}
          caption={t("agency.stat.clients")}
          trend={{
            label:
              cap === undefined
                ? t("agency.stat.noCap")
                : t("agency.stat.left", { left: formatNumber(cap - rows.length), cap: formatNumber(cap) }),
            good: null,
          }}
          loading={clients.isPending}
        />
        <StatCard
          icon={<Activity />}
          value={rows.filter((c) => c.status === "active").length}
          caption={t("agency.stat.active")}
          trend={{
            label: t("agency.stat.suspended", { count: rows.filter((c) => c.status !== "active").length }),
            good: null,
          }}
          loading={clients.isPending}
        />
        {team ? (
          <StatCard
            icon={<Users />}
            tone="info"
            value={members.data?.length ?? 0}
            caption={t("agency.stat.team")}
            loading={members.isPending}
          />
        ) : null}
      </WidgetGrid>
      <nav className="flex gap-7 border-b border-hairline" aria-label={t("agency.title")}>
        <button type="button" className={tabClasses(tab === "clients")} onClick={() => setTab("clients")}>
          {t("agency.tab.clients")}
        </button>
        {team ? (
          <button type="button" className={tabClasses(tab === "team")} onClick={() => setTab("team")}>
            {t("agency.tab.team")}
          </button>
        ) : null}
      </nav>
      {tab === "clients" ? (
        <Clients agency={agency} rows={rows} loading={clients.isPending} error={clients.error} manages={manages} />
      ) : (
        <Team agency={agency} members={members.data ?? []} clients={rows} error={members.error} />
      )}
    </div>
  );
}
