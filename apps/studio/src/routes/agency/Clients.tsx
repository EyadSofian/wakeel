// The Clients tab: the agency's client workspaces, opening, suspending and adding one.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { AgencyClientSummary, AgencySummary } from "@wakeel/contracts/browser";
import { Badge, Button, EmptyState, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { Plus } from "lucide-react";
import { useState } from "react";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { NewClient } from "./AgencyDialogs";
import { useAgencyT } from "./copy";
import { agencyKeys } from "./model";

export function Clients({
  agency,
  rows,
  loading,
  error,
  manages,
}: {
  agency: AgencySummary;
  rows: AgencyClientSummary[];
  loading: boolean;
  error: unknown;
  manages: boolean;
}) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const status = useMutation({
    mutationFn: (c: AgencyClientSummary) =>
      api("PATCH", `/v1/agencies/${agency.id}/clients/${c.workspaceId}`, {
        status: c.status === "active" ? "suspended" : "active",
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: agencyKeys.clients(agency.id) }),
  });
  return (
    <div className="flex flex-col gap-5">
      {agency.permissions.includes("clients.create") ? (
        <div>
          <Button variant="primary" icon={<Plus className="size-icon" />} onClick={() => setAdding(true)}>
            {t("agency.clients.new")}
          </Button>
        </div>
      ) : null}
      {error ? <ProblemBanner error={error} /> : null}
      {status.isError ? <ProblemBanner error={status.error} /> : null}
      {loading ? (
        <Skeleton className="h-control-lg w-full" />
      ) : !rows.length ? (
        <EmptyState title={t("agency.clients.empty.title")} detail={t("agency.clients.empty.detail")} />
      ) : (
        <Table label={t("agency.tab.clients")}>
          <THead>
            <tr>
              <Th>{t("agency.col.client")}</Th>
              <Th>{t("agency.col.workspace")}</Th>
              <Th>{t("agency.col.status")}</Th>
              <Th>{t("agency.col.actions")}</Th>
            </tr>
          </THead>
          <tbody>
            {rows.map((c) => (
              <Tr key={c.workspaceId}>
                <Td>
                  <span dir="auto" className="font-medium text-primary">
                    {c.clientName}
                  </span>
                </Td>
                <Td>
                  <span className="text-secondary" dir="ltr">
                    {c.slug}
                  </span>
                </Td>
                <Td>
                  <Badge tone={c.status === "active" ? "success" : "warning"}>
                    {c.status === "active" ? t("agency.status.active") : t("agency.status.suspended")}
                  </Badge>
                </Td>
                <Td>
                  <div className="flex gap-3">
                    {c.canOpen ? (
                      <Link
                        to="/w/$workspaceId"
                        params={{ workspaceId: c.workspaceId }}
                        className="inline-flex h-control-sm items-center rounded-sm border border-hairline px-5 text-small font-medium text-primary hover:bg-subtle"
                      >
                        {t("agency.clients.open")}
                      </Link>
                    ) : null}
                    {manages ? (
                      <Button size="compact" disabled={status.isPending} onClick={() => status.mutate(c)}>
                        {c.status === "active" ? t("agency.clients.suspend") : t("agency.clients.reactivate")}
                      </Button>
                    ) : null}
                  </div>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      )}
      {adding ? <NewClient agencyId={agency.id} close={() => setAdding(false)} /> : null}
    </div>
  );
}
