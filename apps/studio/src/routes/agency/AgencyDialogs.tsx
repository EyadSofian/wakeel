// The agency's dialogs: add a client, add a person, and give or take away a person's access to a client.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AgencyClientSummary, AgencyMemberSummary, AgencyRole, ClientAccessRole } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, Select } from "@wakeel/ui";
import { api } from "@wakeel/web/api";
import { type ReactNode, useState } from "react";
import type { z } from "zod";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { useAgencyT } from "./copy";
import { agencyKeys } from "./model";

export function NewClient({ agencyId, close }: { agencyId: string; close: () => void }) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const create = useMutation({
    mutationFn: () => api("POST", `/v1/agencies/${agencyId}/clients`, { clientName: name, slug }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: agencyKeys.clients(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title={t("agency.clients.new")}
      footer={
        <>
          <Button onClick={close}>{t("agency.cancel")}</Button>
          <Button
            type="submit"
            form="new-client"
            variant="primary"
            disabled={!name.trim() || slug.length < 3 || create.isPending}
          >
            {t("agency.newClient.submit")}
          </Button>
        </>
      }
    >
      <form
        id="new-client"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        {create.isError ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("agency.newClient.name")}>
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}
        </Field>
        <Field label={t("agency.newClient.slug")} help={t("agency.newClient.slug.help")}>
          {(p) => (
            <Input
              {...p}
              dir="ltr"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              maxLength={40}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}

export function AddMember({ agencyId, close }: { agencyId: string; close: () => void }) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<AgencyRole, "owner">>("developer");
  const add = useMutation({
    mutationFn: () => api("POST", `/v1/agencies/${agencyId}/members`, { email, role }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: agencyKeys.members(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title={t("agency.team.add")}
      description={t("agency.addMember.description")}
      footer={
        <>
          <Button onClick={close}>{t("agency.cancel")}</Button>
          <Button type="submit" form="add-member" variant="primary" disabled={!email.includes("@") || add.isPending}>
            {t("agency.addMember.submit")}
          </Button>
        </>
      }
    >
      <form
        id="add-member"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        {add.isError ? <ProblemBanner error={add.error} /> : null}
        <Field label={t("agency.addMember.email")}>
          {(p) => <Input {...p} type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label={t("agency.col.role")}>
          {(p) => (
            <Select {...p} value={role} onChange={(e) => setRole(e.target.value as Exclude<AgencyRole, "owner">)}>
              <option value="admin">{t("agency.addMember.role.admin")}</option>
              <option value="developer">{t("agency.addMember.role.developer")}</option>
              <option value="support">{t("agency.addMember.role.support")}</option>
              <option value="billing">{t("agency.addMember.role.billing")}</option>
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}

/**
 * Fills `{name}` placeholders with React nodes, so a sentence keeps its word order in every
 * language while names stay in their own `<bdi>`.
 */
function fillNodes(template: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{\w+\})/).map((part, i) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed sentence never reorder.
    return name !== undefined && name in nodes ? <span key={i}>{nodes[name]}</span> : part;
  });
}

/**
 * Takes one person's access to one client away (ADR-099 §7). Their agency membership stays; they
 * can be given access again at any time, so this asks once and does not ask for a name.
 */
export function RevokeAccess({
  agencyId,
  member,
  workspaceId,
  clientName,
  close,
}: {
  agencyId: string;
  member: z.infer<typeof AgencyMemberSummary>;
  workspaceId: string;
  clientName: string;
  close: () => void;
}) {
  const t = useAgencyT();
  const client = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => api("DELETE", `/v1/agencies/${agencyId}/clients/${workspaceId}/access/${member.id}`),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["agencies", agencyId] });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title={t("agency.revoke.title")}
      footer={
        <>
          <Button onClick={close}>{t("agency.cancel")}</Button>
          <Button variant="danger" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
            {revoke.isPending ? t("agency.revoke.working") : t("agency.revoke.confirm")}
          </Button>
        </>
      }
    >
      <p className="text-body text-secondary">
        {fillNodes(t("agency.revoke.body"), {
          member: <bdi className="font-medium text-primary">{member.name}</bdi>,
          client: <bdi className="font-medium text-primary">{clientName}</bdi>,
        })}
      </p>
      {revoke.isError ? <ProblemBanner error={revoke.error} /> : null}
    </Dialog>
  );
}

export function GrantAccess({
  agencyId,
  memberId,
  clients,
  close,
}: {
  agencyId: string;
  memberId: string;
  clients: AgencyClientSummary[];
  close: () => void;
}) {
  const t = useAgencyT();
  const client = useQueryClient();
  const [workspaceId, setWorkspaceId] = useState(clients.at(0)?.workspaceId ?? "");
  const [role, setRole] = useState<ClientAccessRole>("builder");
  const grant = useMutation({
    mutationFn: () => api("PUT", `/v1/agencies/${agencyId}/clients/${workspaceId}/access`, { memberId, role }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: agencyKeys.members(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title={t("agency.grant.title")}
      footer={
        <>
          <Button onClick={close}>{t("agency.cancel")}</Button>
          <Button type="submit" form="grant-access" variant="primary" disabled={!workspaceId || grant.isPending}>
            {t("agency.team.giveAccess")}
          </Button>
        </>
      }
    >
      <form
        id="grant-access"
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          grant.mutate();
        }}
      >
        {grant.isError ? <ProblemBanner error={grant.error} /> : null}
        <Field label={t("agency.grant.client")}>
          {(p) => (
            <Select {...p} value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
              {clients.map((c) => (
                <option key={c.workspaceId} value={c.workspaceId}>
                  {c.clientName}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("agency.grant.role")}>
          {(p) => (
            <Select {...p} value={role} onChange={(e) => setRole(e.target.value as ClientAccessRole)}>
              <option value="admin">{t("agency.access.admin")}</option>
              <option value="builder">{t("agency.access.builder")}</option>
              <option value="viewer">{t("agency.access.viewer")}</option>
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
