import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Navigate,
  Outlet,
  redirect,
  useParams,
} from "@tanstack/react-router";
import { Suspense } from "react";
import { z } from "zod";
import { useSession, useWorkspaces } from "./api/queries";
import type { ConnectionTab } from "./routes/connections/ConnectionDetail";
import { AppShell } from "./shell/AppShell";
import { RequireSession } from "./shell/RequireSession";
import { ErrorState, NotFoundState } from "./shell/States";
import { WorkspaceFrame } from "./shell/WorkspaceFrame";

/*
 * Every screen loads with its route. ADR-066 split off everything behind sign-in; ADR-102 §2 splits
 * the authentication screens too. They used to stay in the entry, which saved an anonymous visitor
 * one round trip and charged every signed-in reload for six screens and a select menu it never
 * shows. The first screen of every visit now costs the entry plus one route chunk.
 */
const SignIn = lazyRouteComponent(() => import("./routes/auth/SignIn"), "SignIn");
const SignUp = lazyRouteComponent(() => import("./routes/auth/SignIn"), "SignUp");
const ForgotPassword = lazyRouteComponent(() => import("./routes/auth/PasswordRecovery"), "ForgotPassword");
const ResetPassword = lazyRouteComponent(() => import("./routes/auth/PasswordRecovery"), "ResetPassword");
const VerifyEmail = lazyRouteComponent(() => import("./routes/auth/VerifyEmail"), "VerifyEmail");
const NewWorkspace = lazyRouteComponent(() => import("./routes/auth/NewWorkspace"), "NewWorkspace");
const AcceptInvite = lazyRouteComponent(() => import("./routes/auth/AcceptInvite"), "AcceptInvite");
const AgentLayout = lazyRouteComponent(() => import("./agents/AgentLayout"), "AgentLayout");
const AgentsHome = lazyRouteComponent(() => import("./agents/AgentsHome"), "AgentsHome");
const BuildScreen = lazyRouteComponent(() => import("./agents/BuildScreen"), "BuildScreen");
const CreateAgent = lazyRouteComponent(() => import("./agents/CreateAgent"), "CreateAgent");
const RunsScreen = lazyRouteComponent(() => import("./agents/RunsScreen"), "RunsScreen");
const TestScreen = lazyRouteComponent(() => import("./agents/TestScreen"), "TestScreen");
const AgentSettings = lazyRouteComponent(() => import("./agents/AgentSettings"), "AgentSettings");
const VersionsScreen = lazyRouteComponent(() => import("./agents/VersionsScreen"), "VersionsScreen");
const ConnectionDetail = lazyRouteComponent(() => import("./routes/connections/ConnectionDetail"), "ConnectionDetail");
const ConnectionsScreen = lazyRouteComponent(
  () => import("./routes/connections/ConnectionsScreen"),
  "ConnectionsScreen",
);
const AgencyScreen = lazyRouteComponent(() => import("./routes/agency/AgencyScreen"), "AgencyScreen");
const Gallery = lazyRouteComponent(() => import("./routes/Gallery"), "Gallery");
const KnowledgeScreen = lazyRouteComponent(() => import("./routes/knowledge/KnowledgeScreen"), "KnowledgeScreen");
const ModelsSettings = lazyRouteComponent(() => import("./routes/settings/models/ModelsSettings"), "ModelsSettings");
const TablesScreen = lazyRouteComponent(() => import("./routes/tables/TablesScreen"), "TablesScreen");
const AuditLog = lazyRouteComponent(() => import("./routes/workspace/AuditLog"), "AuditLog");
const UsageScreen = lazyRouteComponent(() => import("./routes/workspace/UsageScreen"), "UsageScreen");
const ApiKeys = lazyRouteComponent(() => import("./routes/workspace/ApiKeys"), "ApiKeys");
const General = lazyRouteComponent(() => import("./routes/workspace/General"), "General");
const Members = lazyRouteComponent(() => import("./routes/workspace/Members"), "Members");
// Its QR encoder is needed only while enrolling two-step verification (ADR-102 §2).
const SecurityScreen = lazyRouteComponent(() => import("./routes/account/SecurityScreen"), "SecurityScreen");

/**
 * Every workspace screen's code, fetched in the browser's idle time once the frame is up (ADR-092),
 * so moving between pages never waits on the network and never suspends to a blank area.
 */
export function preloadScreens(): void {
  for (const screen of [
    AgentLayout,
    AgentsHome,
    BuildScreen,
    CreateAgent,
    RunsScreen,
    TestScreen,
    VersionsScreen,
    AgentSettings,
    ConnectionDetail,
    ConnectionsScreen,
    AgencyScreen,
    KnowledgeScreen,
    ModelsSettings,
    TablesScreen,
    ApiKeys,
    AuditLog,
    UsageScreen,
    General,
    Members,
  ])
    void screen.preload?.();
}

/** One boundary for every lazily-loaded screen. Blank, because a flash of spinner is worse. */
const rootRoute = createRootRoute({
  component: function Root() {
    return (
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    );
  },
  notFoundComponent: NotFoundState,
  errorComponent: () => <ErrorState />,
});

/** `/`: signed out → sign in; no workspace yet → create one; otherwise the first workspace. */
function Landing() {
  const session = useSession();
  const workspaces = useWorkspaces(session.data != null);
  if (session.isPending) return null;
  if (session.isError) return <ErrorState />;
  if (session.data === null) return <Navigate to="/sign-in" replace />;
  if (workspaces.isPending) return null;
  if (workspaces.isError) return <ErrorState />;
  const first = workspaces.data[0];
  if (!first) return <Navigate to="/new" replace />;
  return <Navigate to="/w/$workspaceId" params={{ workspaceId: first.id }} replace />;
}

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Landing });

/*
 * What a screen may say after a redirect. An enum, not a message and not a URL: the sending screen
 * names an outcome and the receiving screen owns the words, so nothing arrives from the address bar
 * that can be rendered, translated wrongly, or used to point somewhere else.
 */
/*
 * "signed-out" was here and is deliberately gone. Signing out already shows the sign-in
 * screen, which is the whole message; a banner saying it happened is a second telling of
 * something the person just did on purpose. The others survive because each reports something
 * the person cannot otherwise see: a password that changed, an address that was confirmed, a
 * session that ended without them asking.
 */
export const AUTH_NOTICES = ["password-updated", "email-verified", "session-expired"] as const;
export type AuthNotice = (typeof AUTH_NOTICES)[number];

const redirectSearch = z.object({
  redirect: z.string().max(2000).optional(),
  notice: z.enum(AUTH_NOTICES).optional(),
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  validateSearch: redirectSearch,
  component: function SignInRoute() {
    const { redirect: to, notice } = signInRoute.useSearch();
    return <SignIn {...(to === undefined ? {} : { redirect: to })} {...(notice === undefined ? {} : { notice })} />;
  },
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-up",
  validateSearch: redirectSearch,
  component: function SignUpRoute() {
    const { redirect: to } = signUpRoute.useSearch();
    return <SignUp {...(to === undefined ? {} : { redirect: to })} />;
  },
});

const tokenSearch = z.object({ token: z.string().max(512).optional() });

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  component: ForgotPassword,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  validateSearch: tokenSearch,
  component: function ResetPasswordRoute() {
    const { token } = resetPasswordRoute.useSearch();
    return <ResetPassword token={token} />;
  },
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/verify-email",
  validateSearch: tokenSearch,
  component: function VerifyEmailRoute() {
    const { token } = verifyEmailRoute.useSearch();
    return <VerifyEmail token={token} />;
  },
});

/** Account security (ADR-078 §3): two-step verification, which the Back Office requires. */
const securityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account/security",
  component: () => <RequireSession>{() => <SecurityScreen />}</RequireSession>,
});

const newWorkspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/new",
  component: () => <RequireSession>{() => <NewWorkspace />}</RequireSession>,
});

const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invite/$token",
  component: function InviteRoute() {
    const { token } = inviteRoute.useParams();
    return <RequireSession>{() => <AcceptInvite token={token} />}</RequireSession>;
  },
});

const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/w/$workspaceId",
  // ADR-092: one frame for every page of the workspace; pages swap inside it.
  component: function WorkspaceRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <WorkspaceFrame workspaceId={workspaceId} preload={preloadScreens} />;
  },
});

const homeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  component: function HomeRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AgentsHome workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Create an agent from a description and files (ADR-079 §3). */
const newAgentRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/new-agent",
  component: function NewAgentRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <CreateAgent workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** One agent: loads its draft once for Build, Test and Runs (AgentLayout, ADR-079). */
const botRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/b/$botId",
  component: function BotRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <RequireSession>{() => <AgentLayout key={botId} workspaceId={workspaceId} botId={botId} />}</RequireSession>;
  },
});

const buildRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/",
  component: function BuildRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <BuildScreen workspaceId={workspaceId} botId={botId} />;
  },
});

const testRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/test",
  component: function TestRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <TestScreen workspaceId={workspaceId} botId={botId} />;
  },
});

/** Conversations (ADR-099 §5): live threads by default, or every answer with `?view=runs`. */
const runsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/runs",
  validateSearch: z.object({ view: z.enum(["conversations", "runs"]).optional() }),
  component: function RunsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    const { view } = runsRoute.useSearch();
    return <RunsScreen workspaceId={workspaceId} botId={botId} view={view ?? "conversations"} />;
  },
});

/** The agent's published versions: history, roll back, restore (ADR-099 §1). */
const versionsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/versions",
  component: function VersionsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <VersionsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

/** The agent's secrets per environment, and export and import (ADR-099 §2–3). */
const agentSettingsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/settings",
  component: function AgentSettingsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <AgentSettings workspaceId={workspaceId} botId={botId} />;
  },
});

const knowledgeRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/knowledge",
  component: function KnowledgeRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <KnowledgeScreen workspaceId={workspaceId} botId={botId} />;
  },
});
const knowledgeDetailRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/knowledge/$kbId",
  component: function KnowledgeDetailRoute() {
    const { workspaceId, botId, kbId } = knowledgeDetailRoute.useParams();
    return <KnowledgeScreen workspaceId={workspaceId} botId={botId} kbId={kbId} />;
  },
});

const tablesRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/tables",
  component: function TablesRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <TablesScreen workspaceId={workspaceId} botId={botId} />;
  },
});
const tableDetailRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/tables/$tableId",
  component: function TableDetailRoute() {
    const { workspaceId, botId, tableId } = tableDetailRoute.useParams();
    return <TablesScreen workspaceId={workspaceId} botId={botId} tableId={tableId} />;
  },
});

/** Connections (task 5.5, design system §5.11): the list, and one connection's tabs as addresses. */
const botConnectionsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections",
  component: function BotConnectionsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <ConnectionsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

function ConnectionRoute({ tab }: { tab: ConnectionTab }) {
  const { workspaceId } = workspaceRoute.useParams();
  const { botId } = botRoute.useParams();
  const { connectionId } = useParams({ strict: false }) as { connectionId: string };
  return (
    <ConnectionDetail
      key={connectionId}
      workspaceId={workspaceId}
      botId={botId}
      connectionId={connectionId}
      tab={tab}
    />
  );
}
const connectionSetupRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId",
  component: () => <ConnectionRoute tab="setup" />,
});
const connectionDeliveriesRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId/deliveries",
  component: () => <ConnectionRoute tab="deliveries" />,
});
const connectionTestRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/connections/$connectionId/test",
  component: () => <ConnectionRoute tab="test" />,
});

const settingsIndexRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings",
  beforeLoad: ({ params }) => {
    throw redirect({ to: "/w/$workspaceId/settings/general", params });
  },
});

const generalRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/general",
  component: function GeneralRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <General workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** The agency dashboard (ADR-085 phase 4). */
const agencyRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/agency",
  component: function AgencyRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AgencyScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

const membersRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/members",
  component: function MembersRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <Members workspaceId={workspaceId} />}</RequireSession>;
  },
});

const apiKeysRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/api-keys",
  component: function ApiKeysRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ApiKeys workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Settings → Audit log (ADR-099 §5). */
const auditRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/audit",
  component: function AuditRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <AuditLog workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Usage across the workspace's agents (ADR-099 §6). */
const usageRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/usage",
  component: function UsageRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <UsageScreen workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** Settings → Models (task 6.2): provider keys and the default models. */
const modelsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/models",
  component: function ModelsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ModelsSettings workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** The component gallery is a development tool, never shown to customers, so its title is not translated. */
const GALLERY_TITLE = "Gallery";

const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/__gallery",
  component: () => (
    <AppShell title={GALLERY_TITLE}>
      <Gallery />
    </AppShell>
  ),
});

/** Dev-only: renders the error state so the review loop can shoot it. */
const errorPreviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/__gallery/error",
  loader: () => {
    throw new Error("Error state preview");
  },
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    indexRoute,
    signInRoute,
    signUpRoute,
    forgotPasswordRoute,
    resetPasswordRoute,
    verifyEmailRoute,
    newWorkspaceRoute,
    securityRoute,
    inviteRoute,
    workspaceRoute.addChildren([
      homeRoute,
      newAgentRoute,
      botRoute.addChildren([
        buildRoute,
        testRoute,
        runsRoute,
        versionsRoute,
        agentSettingsRoute,
        botConnectionsRoute,
        knowledgeRoute,
        tablesRoute,
        tableDetailRoute,
        knowledgeDetailRoute,
        connectionSetupRoute,
        connectionDeliveriesRoute,
        connectionTestRoute,
      ]),
      agencyRoute,
      settingsIndexRoute,
      generalRoute,
      membersRoute,
      apiKeysRoute,
      modelsRoute,
      auditRoute,
      usageRoute,
    ]),
    galleryRoute,
    errorPreviewRoute,
  ]),
  // A screen's code starts loading when the pointer rests on its link, so the swap is immediate.
  defaultPreload: "intent",
  defaultNotFoundComponent: NotFoundState,
  defaultErrorComponent: () => <ErrorState />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
