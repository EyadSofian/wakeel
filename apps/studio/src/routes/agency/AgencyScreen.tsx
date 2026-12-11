import { Buildings, Plus, UserPlus } from "@phosphor-icons/react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AgencyClientSummary,
  AgencyMemberSummary,
  type AgencyRole,
  AgencySummary,
  type ClientAccessRole,
  QuotaStatus,
} from "@wakeel/contracts";
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
  tabClasses,
} from "@wakeel/ui";
import { useState } from "react";
import { z } from "zod";
import { api } from "../../api/client";
import { AppShell } from "../../shell/AppShell";
import { Page, PageHeader } from "../../shell/PageHeader";
import { ProblemBanner } from "../../shell/ProblemBanner";

/**
 * The agency dashboard (ADR-085 phase 4): an agency's clients and team in one place. Every number
 * is the API's; access to a client is a real membership the server provisions, so "Open" simply
 * goes to that client's workspace.
 */

const keys = {
  agencies: ["agencies"] as const,
  clients: (id: string) => ["agencies", id, "clients"] as const,
  members: (id: string) => ["agencies", id, "members"] as const,
  quota: (ws: string) => ["quota", ws] as const,
};

export function useAgencies() {
  return useQuery({
    queryKey: keys.agencies,
    queryFn: async () => z.object({ data: z.array(AgencySummary) }).parse(await api("GET", "/v1/agencies")).data,
  });
}

function useQuota(ws: string) {
  return useQuery({
    queryKey: keys.quota(ws),
    queryFn: async () => QuotaStatus.parse(await api("GET", `/v1/workspaces/${ws}/quota`)),
  });
}

const ROLE_LABEL: Record<AgencyRole, string> = {
  owner: "Owner",
  admin: "Admin",
  developer: "Developer",
  billing: "Billing",
  support: "Support",
};

export function AgencyScreen({ workspaceId }: { workspaceId: string }) {
  const agencies = useAgencies();
  const quota = useQuota(workspaceId);
  // The agency this workspace is home to, or else the first agency the person belongs to.
  const agency = agencies.data?.find((a) => a.homeWorkspaceId === workspaceId) ?? agencies.data?.at(0) ?? undefined;
  return (
    <AppShell title={<span className="text-primary">Agency</span>} active="Agency" workspaceId={workspaceId}>
      <Page>
        {agencies.isError ? (
          <ProblemBanner error={agencies.error} />
        ) : agencies.isPending || quota.isPending ? (
          <div role="status" aria-label="Loading the agency">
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
  const client = useQueryClient();
  const [name, setName] = useState("");
  const open = useMutation({
    mutationFn: () => api("POST", `/v1/workspaces/${workspaceId}/agency`, { name }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.agencies }),
  });
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Agency"
        description="Build and run AI agents for your clients: one workspace per client, your team given access to the ones they work on."
      />
      {onAgencyPlan ? (
        <form
          className="flex max-w-chat-column flex-col gap-5 rounded-xl border border-hairline bg-surface p-8"
          onSubmit={(e) => {
            e.preventDefault();
            open.mutate();
          }}
        >
          {open.isError ? <ProblemBanner error={open.error} /> : null}
          <Field label="Agency name">
            {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}
          </Field>
          <div>
            <Button type="submit" variant="primary" disabled={!name.trim() || open.isPending}>
              Open your agency
            </Button>
          </div>
        </form>
      ) : (
        <EmptyState
          title="The Agency plan includes an agency"
          detail="Move this workspace to the Agency plan to create client workspaces and manage them from here."
        />
      )}
    </div>
  );
}

function Dashboard({ agency }: { agency: AgencySummary }) {
  const [tab, setTab] = useState<"clients" | "team">("clients");
  const manages = agency.permissions.includes("clients.manage");
  const team = agency.permissions.includes("members.manage");
  const clients = useQuery({
    queryKey: keys.clients(agency.id),
    queryFn: async () =>
      z.object({ data: z.array(AgencyClientSummary) }).parse(await api("GET", `/v1/agencies/${agency.id}/clients`))
        .data,
  });
  const members = useQuery({
    queryKey: keys.members(agency.id),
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
        title={
          <span className="flex items-center gap-4">
            <Buildings className="size-icon-lg text-accent-text" weight="duotone" aria-hidden="true" />
            <span dir="auto">{agency.name}</span>
          </span>
        }
        description={`You are ${ROLE_LABEL[agency.role].toLowerCase()} of this agency.`}
      />
      <dl className="grid grid-cols-3 gap-6">
        <Stat label="Client workspaces" value={cap === undefined ? `${rows.length}` : `${rows.length} of ${cap}`} />
        <Stat label="Active clients" value={`${rows.filter((c) => c.status === "active").length}`} />
        <Stat label="Team members" value={team ? `${members.data?.length ?? "…"}` : "—"} />
      </dl>
      <nav className="flex gap-7 border-b border-hairline" aria-label="Agency">
        <button type="button" className={tabClasses(tab === "clients")} onClick={() => setTab("clients")}>
          Clients
        </button>
        {team ? (
          <button type="button" className={tabClasses(tab === "team")} onClick={() => setTab("team")}>
            Team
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-hairline bg-surface p-7">
      <dt className="text-small text-secondary">{label}</dt>
      <dd className="text-heading font-semibold tabular-nums text-primary">{value}</dd>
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
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const status = useMutation({
    mutationFn: (c: AgencyClientSummary) =>
      api("PATCH", `/v1/agencies/${agency.id}/clients/${c.workspaceId}`, {
        status: c.status === "active" ? "suspended" : "active",
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.clients(agency.id) }),
  });
  return (
    <div className="flex flex-col gap-5">
      {agency.permissions.includes("clients.create") ? (
        <div>
          <Button variant="primary" icon={<Plus className="size-icon" />} onClick={() => setAdding(true)}>
            New client
          </Button>
        </div>
      ) : null}
      {error ? <ProblemBanner error={error} /> : null}
      {status.isError ? <ProblemBanner error={status.error} /> : null}
      {loading ? (
        <Skeleton className="h-control-lg w-full" />
      ) : !rows.length ? (
        <EmptyState
          title="No clients yet"
          detail="Each client gets its own workspace, with its own agents, knowledge and members."
        />
      ) : (
        <Table label="Clients">
          <THead>
            <tr>
              <Th>Client</Th>
              <Th>Workspace</Th>
              <Th>Status</Th>
              <Th>Actions</Th>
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
                  <span className="text-secondary">{c.slug}</span>
                </Td>
                <Td>
                  <Badge tone={c.status === "active" ? "success" : "warning"}>
                    {c.status === "active" ? "Active" : "Suspended"}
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
                        Open
                      </Link>
                    ) : null}
                    {manages ? (
                      <Button size="compact" disabled={status.isPending} onClick={() => status.mutate(c)}>
                        {c.status === "active" ? "Suspend" : "Reactivate"}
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
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const create = useMutation({
    mutationFn: () => api("POST", `/v1/agencies/${agencyId}/clients`, { clientName: name, slug }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.clients(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title="New client"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            type="submit"
            form="new-client"
            variant="primary"
            disabled={!name.trim() || slug.length < 3 || create.isPending}
          >
            Create client workspace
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
        <Field label="Client name">
          {(p) => <Input {...p} dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />}
        </Field>
        <Field label="Workspace address" help="Lower-case letters, digits and hyphens.">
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
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [granting, setGranting] = useState<string>();
  const remove = useMutation({
    mutationFn: (id: string) => api("DELETE", `/v1/agencies/${agency.id}/members/${id}`),
    onSuccess: () => client.invalidateQueries({ queryKey: ["agencies", agency.id] }),
  });
  const nameOf = (ws: string) => clients.find((c) => c.workspaceId === ws)?.clientName ?? ws;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button variant="primary" icon={<UserPlus className="size-icon" />} onClick={() => setAdding(true)}>
          Add team member
        </Button>
      </div>
      {error ? <ProblemBanner error={error} /> : null}
      {remove.isError ? <ProblemBanner error={remove.error} /> : null}
      <Table label="Team">
        <THead>
          <tr>
            <Th>Person</Th>
            <Th>Role</Th>
            <Th>Clients</Th>
            <Th>Actions</Th>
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
              <Td>{ROLE_LABEL[m.role]}</Td>
              <Td>
                <span className="whitespace-normal text-secondary" dir="auto">
                  {m.role === "owner"
                    ? "All clients"
                    : m.clients.map((c) => nameOf(c.workspaceId)).join(", ") || "None yet"}
                </span>
              </Td>
              <Td>
                {m.role === "owner" ? null : (
                  <div className="flex gap-3">
                    <Button size="compact" onClick={() => setGranting(m.id)}>
                      Give access
                    </Button>
                    <Button
                      size="compact"
                      variant="danger"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(m.id)}
                    >
                      Remove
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
    </div>
  );
}

function AddMember({ agencyId, close }: { agencyId: string; close: () => void }) {
  const client = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<AgencyRole, "owner">>("developer");
  const add = useMutation({
    mutationFn: () => api("POST", `/v1/agencies/${agencyId}/members`, { email, role }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.members(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title="Add team member"
      description="They need a Wakeelk account. They reach no client until you give them access."
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" form="add-member" variant="primary" disabled={!email.includes("@") || add.isPending}>
            Add to the agency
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
        <Field label="Email">
          {(p) => <Input {...p} type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Role">
          {(p) => (
            <Select {...p} value={role} onChange={(e) => setRole(e.target.value as Exclude<AgencyRole, "owner">)}>
              <option value="admin">Admin: manages clients and the team</option>
              <option value="developer">Developer: builds in the clients given</option>
              <option value="support">Support: helps in the clients given</option>
              <option value="billing">Billing: manages client billing</option>
            </Select>
          )}
        </Field>
      </form>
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
  const client = useQueryClient();
  const [workspaceId, setWorkspaceId] = useState(clients.at(0)?.workspaceId ?? "");
  const [role, setRole] = useState<ClientAccessRole>("builder");
  const grant = useMutation({
    mutationFn: () => api("PUT", `/v1/agencies/${agencyId}/clients/${workspaceId}/access`, { memberId, role }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.members(agencyId) });
      close();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) close();
      }}
      title="Give access to a client"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" form="grant-access" variant="primary" disabled={!workspaceId || grant.isPending}>
            Give access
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
        <Field label="Client">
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
        <Field label="Role in the client's workspace">
          {(p) => (
            <Select {...p} value={role} onChange={(e) => setRole(e.target.value as ClientAccessRole)}>
              <option value="admin">Admin</option>
              <option value="builder">Builder</option>
              <option value="viewer">Viewer</option>
            </Select>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
