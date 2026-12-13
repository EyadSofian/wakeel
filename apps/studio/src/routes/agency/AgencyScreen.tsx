import { Buildings, Plus, Pulse, UserPlus, UsersThree, X } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AgencyClientSummary,
  AgencyMemberSummary,
  type AgencyRole,
  type AgencySummary,
  type ClientAccessRole,
} from "@wakeel/contracts/browser";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  StatCard,
  Table,
  Td,
  THead,
  Th,
  Tr,
  tabClasses,
  WidgetGrid,
} from "@wakeel/ui";
import { type ReactNode, useState } from "react";
import { z } from "zod";
import { api } from "../../api/client";
import { keys, useAgencies, useQuota } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";

/**
 * The agency dashboard (ADR-085 phase 4): an agency's clients and team in one place. Every number
 * is the API's; access to a client is a real membership the server provisions, so "Open" simply
 * goes to that client's workspace.
 */

const agencyKeys = {
  clients: (id: string) => ["agencies", id, "clients"] as const,
  members: (id: string) => ["agencies", id, "members"] as const,
};

const ROLE_LABEL: Record<AgencyRole, MessageKey> = {
  owner: "agency.role.owner",
  admin: "agency.role.admin",
  developer: "agency.role.developer",
  billing: "agency.role.billing",
  support: "agency.role.support",
};

/** "You are … of this agency.", one sentence per role so each language words it whole. */
const YOU_ARE: Record<AgencyRole, MessageKey> = {
  owner: "agency.youAre.owner",
  admin: "agency.youAre.admin",
  developer: "agency.youAre.developer",
  billing: "agency.youAre.billing",
  support: "agency.youAre.support",
};

export function AgencyScreen({ workspaceId }: { workspaceId: string }) {
  const t = useT();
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
  const t = useT();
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
  const { t, formatNumber } = useLocale();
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
          icon={<Buildings weight="duotone" />}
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
          icon={<Pulse weight="duotone" />}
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
            icon={<UsersThree weight="duotone" />}
            tone="neutral"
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

function Clients({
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
  const t = useT();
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

function NewClient({ agencyId, close }: { agencyId: string; close: () => void }) {
  const t = useT();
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

function Team({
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
  const t = useT();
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

function AddMember({ agencyId, close }: { agencyId: string; close: () => void }) {
  const t = useT();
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

const ACCESS_LABEL: Record<ClientAccessRole, MessageKey> = {
  admin: "agency.access.admin",
  builder: "agency.access.builder",
  viewer: "agency.access.viewer",
};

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
function RevokeAccess({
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
  const t = useT();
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

function GrantAccess({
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
  const t = useT();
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
