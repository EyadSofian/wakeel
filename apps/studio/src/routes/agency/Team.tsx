// The Team tab: the agency's people, their roles and which clients each can reach.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AgencyClientSummary, AgencyMemberSummary, AgencySummary } from "@wakeel/contracts/browser";
import { Button, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { UserPlus, X } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AddMember, GrantAccess, RevokeAccess } from "./AgencyDialogs";
import { useAgencyT } from "./copy";
import { ACCESS_LABEL, ROLE_LABEL } from "./model";

export function Team({
  agency,
  members,
  clients,
  error,
}: {
  agency: AgencySummary;
  members: z.infer<typeof AgencyMemberSummary>[];
  clients: AgencyClientSummary[];
  error: unknown;
}) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [granting, setGranting] = useState<string>();
  const [revoking, setRevoking] = useState<{ member: z.infer<typeof AgencyMemberSummary>; workspaceId: string }>();
  // Granting and revoking a client's access is `clients.manage`; the server enforces it too.
  const manages = agency.permissions.includes("clients.manage");
  const remove = useMutation({
    mutationFn: (id: string) => api("DELETE", `/v1/agencies/${agency.id}/members/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["agencies", agency.id] }),
  });
  const nameOf = (ws: string) => clients.find((c) => c.workspaceId === ws)?.clientName ?? ws;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button variant="primary" icon={<UserPlus className="size-icon" />} onClick={() => setAdding(true)}>
          {t("agency.team.add")}
        </Button>
      </div>
      {error ? <ProblemBanner error={error} /> : null}
      {remove.isError ? <ProblemBanner error={remove.error} /> : null}
      <Table label={t("agency.tab.team")}>
        <THead>
          <tr>
            <Th>{t("agency.col.person")}</Th>
            <Th>{t("agency.col.role")}</Th>
            <Th>{t("agency.tab.clients")}</Th>
            <Th>{t("agency.col.actions")}</Th>
          </tr>
        </THead>
        <tbody>
          {members.map((m) => (
            <Tr key={m.id}>
              <Td>
                <div className="flex flex-col">
                  <span dir="auto" className="font-medium text-primary">
                    {m.name}
                  </span>
                  <span className="text-small text-tertiary">{m.email}</span>
                </div>
              </Td>
              <Td>{t(ROLE_LABEL[m.role])}</Td>
              <Td>
                {m.role === "owner" ? (
                  <span className="text-secondary">{t("agency.team.allClients")}</span>
                ) : m.clients.length === 0 ? (
                  <span className="text-secondary">{t("agency.team.noneYet")}</span>
                ) : (
                  <ul className="flex flex-wrap gap-2" aria-label={t("agency.team.clientsOf", { name: m.name })}>
                    {m.clients.map((c) => (
                      <li
                        key={c.workspaceId}
                        className="inline-flex items-center gap-2 rounded-full border border-hairline bg-subtle py-1 ps-3 pe-2 text-small text-primary"
                      >
                        <span dir="auto">{nameOf(c.workspaceId)}</span>
                        <span className="text-tertiary">· {t(ACCESS_LABEL[c.role])}</span>
                        {manages ? (
                          <button
                            type="button"
                            className="rounded-full p-1 text-tertiary hover:bg-surface hover:text-primary"
                            aria-label={t("agency.team.removeAccessOf", {
                              name: m.name,
                              client: nameOf(c.workspaceId),
                            })}
                            onClick={() => setRevoking({ member: m, workspaceId: c.workspaceId })}
                          >
                            <X className="size-icon-sm" aria-hidden="true" />
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </Td>
              <Td>
                {m.role === "owner" ? null : (
                  <div className="flex gap-3">
                    <Button size="compact" onClick={() => setGranting(m.id)}>
                      {t("agency.team.giveAccess")}
                    </Button>
                    <Button
                      size="compact"
                      variant="danger"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(m.id)}
                    >
                      {t("agency.team.remove")}
                    </Button>
                  </div>
                )}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
      {adding ? <AddMember agencyId={agency.id} close={() => setAdding(false)} /> : null}
      {granting ? (
        <GrantAccess agencyId={agency.id} memberId={granting} clients={clients} close={() => setGranting(undefined)} />
      ) : null}
      {revoking ? (
        <RevokeAccess
          agencyId={agency.id}
          member={revoking.member}
          workspaceId={revoking.workspaceId}
          clientName={nameOf(revoking.workspaceId)}
          close={() => setRevoking(undefined)}
        />
      ) : null}
    </div>
  );
}
