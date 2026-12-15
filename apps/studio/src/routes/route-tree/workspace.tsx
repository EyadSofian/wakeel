// The workspace frame and its pages outside an agent: home, a new agent, the agency, usage and settings.
import { createRoute, redirect } from "@tanstack/react-router";
import { RequireSession } from "../../shell/RequireSession";
import { WorkspaceFrame } from "../../shell/WorkspaceFrame";
import { rootRoute } from "./root";
import {
  AgencyScreen,
  AgentsHome,
  ApiKeys,
  AuditLog,
  Billing,
  CreateAgent,
  General,
  Members,
  ModelsSettings,
  preloadScreens,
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
