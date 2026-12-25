// The workspace frame and its pages outside an agent: home, a new agent, the agency, usage and settings.
import { createRoute, redirect, useNavigate } from "@tanstack/react-router";
import type { ChannelKind } from "@wakeel/contracts/browser";
import { RequireSession } from "../../shell/RequireSession";
import { WorkspaceFrame } from "../../shell/WorkspaceFrame";
import { rootRoute } from "./root";
import {
  AgencyScreen,
  AgentsHome,
  ApiKeys,
  AuditLog,
  Billing,
  ContactsScreen,
  CreateAgent,
  DealsScreen,
  General,
  InboxScreen,
  IntegrationsHub,
  Members,
  ModelsSettings,
  PipelinesScreen,
  preloadScreens,
  TasksScreen,
  TicketsScreen,
  UsageScreen,
} from "./screens";

export const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId",
  // ADR-092: one frame for every page of the workspace; pages swap inside it.
  component: function WorkspaceRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <WorkspaceFrame workspaceId={workspaceId} preload={preloadScreens} />;
  },
});

export const homeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  component: function HomeRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AgentsHome workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Create an agent from a description and files (ADR-079 §3). */
export const newAgentRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/new-agent",
  component: function NewAgentRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <CreateAgent workspaceId={workspaceId} />}</RequireSession>;
  },
});

const connectSearch = (search: Record<string, unknown>): { connect?: string; agent?: string } => ({
  ...(typeof search["connect"] === "string" ? { connect: search["connect"] } : {}),
  ...(typeof search["agent"] === "string" && /^bot_[0-9a-hjkmnp-tv-z]{26}$/.test(search["agent"])
    ? { agent: search["agent"] }
    : {}),
});

export const settingsIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/w/$workspaceId/settings/general", params });
  },
});

export const generalRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/general",
  component: function GeneralRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <General workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** The agency dashboard (ADR-085 phase 4). */
export const agencyRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/agency",
  component: function AgencyRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AgencyScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

export const membersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/members",
  component: function MembersRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <Members workspaceId={workspaceId} />}</RequireSession>;
  },
});

export const apiKeysRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/api-keys",
  component: function ApiKeysRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ApiKeys workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Settings → Audit log (ADR-099 §5). */
export const auditRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/audit",
  component: function AuditRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AuditLog workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Usage across the workspace's agents (ADR-099 §6). */
export const usageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/usage",
  component: function UsageRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <UsageScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Settings → Models (task 6.2): provider keys and the default models. */
export const modelsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/models",
  component: function ModelsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ModelsSettings workspaceId={workspaceId} />}</RequireSession>;
  },
});

/**
 * Settings → Integrations (ADR-140): the channels and the apps of other systems.
 * `?connect=whatsapp&agent=bot_…` opens the connect dialog at once (a link from an agent's page).
 */
export const integrationsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/integrations",
  validateSearch: connectSearch,
  component: function IntegrationsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { connect, agent } = integrationsRoute.useSearch();
    return (
      <RequireSession>
        {() => <IntegrationsHub workspaceId={workspaceId} connect={connect as ChannelKind | undefined} agent={agent} />}
      </RequireSession>
    );
  },
});

/**
 * Settings → Billing (ADR-106). Polar sends a buyer back here with `?checkout=<id>`, and
 * `/billing/welcome` with `?claimed=true` after a pay-first purchase is claimed; the screen waits for
 * the api to show the payment, offers its invoice, and drops the parameter. Neither grants anything.
 */
export const billingRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/billing",
  validateSearch: (search: Record<string, unknown>): { checkout?: string; claimed?: true } => ({
    ...(typeof search["checkout"] === "string" && search["checkout"] !== "" ? { checkout: search["checkout"] } : {}),
    ...(search["claimed"] === true || search["claimed"] === "true" ? { claimed: true as const } : {}),
  }),
  component: function BillingRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <Billing workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** The Inbox (ADR-113): `?thread=` keeps the open conversation in the address, so it survives a reload and can be shared. */
export const inboxRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/inbox",
  validateSearch: (search: Record<string, unknown>): { thread?: string } => ({
    ...(typeof search["thread"] === "string" && /^thr_[0-9a-hjkmnp-tv-z]{26}$/.test(search["thread"])
      ? { thread: search["thread"] }
      : {}),
  }),
  component: function InboxRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { thread } = inboxRoute.useSearch();
    const navigate = useNavigate();
    return (
      <RequireSession>
        {() => (
          <InboxScreen
            workspaceId={workspaceId}
            threadId={thread}
            onOpen={(id) =>
              void navigate({ to: "/w/$workspaceId/inbox", params: { workspaceId }, search: id ? { thread: id } : {} })
            }
          />
        )}
      </RequireSession>
    );
  },
});

export const contactsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/contacts",
  component: function ContactsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ContactsScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Channels moved into Settings → Integrations (ADR-140); saved addresses still arrive there. */
export const channelsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/channels",
  validateSearch: connectSearch,
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: "/w/$workspaceId/settings/integrations", params, search, replace: true });
  },
});

/** Deals (ADR-115): `?deal=` keeps the open deal in the address, so it survives a reload and can be shared. */
export const dealsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/deals",
  validateSearch: (search: Record<string, unknown>): { deal?: string } => ({
    ...(typeof search["deal"] === "string" && /^deal_[0-9a-hjkmnp-tv-z]{26}$/.test(search["deal"])
      ? { deal: search["deal"] }
      : {}),
  }),
  component: function DealsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { deal } = dealsRoute.useSearch();
    const navigate = useNavigate();
    return (
      <RequireSession>
        {() => (
          <DealsScreen
            workspaceId={workspaceId}
            dealId={deal}
            onOpen={(id) =>
              void navigate({ to: "/w/$workspaceId/deals", params: { workspaceId }, search: id ? { deal: id } : {} })
            }
          />
        )}
      </RequireSession>
    );
  },
});

/** Tickets (ADR-139): `?ticket=` keeps the open ticket in the address, as deals do. */
export const ticketsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/tickets",
  validateSearch: (search: Record<string, unknown>): { ticket?: string } => ({
    ...(typeof search["ticket"] === "string" && /^tkt_[0-9a-hjkmnp-tv-z]{26}$/.test(search["ticket"])
      ? { ticket: search["ticket"] }
      : {}),
  }),
  component: function TicketsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { ticket } = ticketsRoute.useSearch();
    const navigate = useNavigate();
    return (
      <RequireSession>
        {() => (
          <TicketsScreen
            workspaceId={workspaceId}
            ticketId={ticket}
            onOpen={(id) =>
              void navigate({
                to: "/w/$workspaceId/tickets",
                params: { workspaceId },
                search: id ? { ticket: id } : {},
              })
            }
          />
        )}
      </RequireSession>
    );
  },
});

export const tasksRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/tasks",
  component: function TasksRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <TasksScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

export const pipelinesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/pipelines",
  component: function PipelinesRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <PipelinesScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});
