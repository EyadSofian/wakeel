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
import { AcceptInvite } from "./routes/auth/AcceptInvite";
import { NewWorkspace } from "./routes/auth/NewWorkspace";
import { ForgotPassword, ResetPassword } from "./routes/auth/PasswordRecovery";
import { SignIn, SignUp } from "./routes/auth/SignIn";
import { VerifyEmail } from "./routes/auth/VerifyEmail";
import type { ConnectionTab } from "./routes/connections/ConnectionDetail";
import { AppShell } from "./shell/AppShell";
import { RequireSession } from "./shell/RequireSession";
import { ErrorState, NotFoundState } from "./shell/States";

/*
 * Everything behind sign-in loads on demand (ADR-066). The authentication routes are the only
 * screens an anonymous visitor can reach, and they were paying to download the canvas, the
 * editors, the trace viewer and every workspace screen before showing a password box.
 *
 * The auth screens themselves stay eagerly imported: they are the entry point, and a lazy chunk
 * there would only add a round trip to the thing the visitor is waiting for.
 */
const BotCanvas = lazyRouteComponent(() => import("./routes/bot/BotCanvas"), "BotCanvas");
const BotLayout = lazyRouteComponent(() => import("./routes/bot/BotLayout"), "BotLayout");
const ConnectionDetail = lazyRouteComponent(() => import("./routes/connections/ConnectionDetail"), "ConnectionDetail");
const ConnectionsScreen = lazyRouteComponent(
  () => import("./routes/connections/ConnectionsScreen"),
  "ConnectionsScreen",
);
const ConversationsScreen = lazyRouteComponent(
  () => import("./routes/conversations/ConversationsScreen"),
  "ConversationsScreen",
);
const EvalsScreen = lazyRouteComponent(() => import("./routes/evals/EvalsScreen"), "EvalsScreen");
const Gallery = lazyRouteComponent(() => import("./routes/Gallery"), "Gallery");
const KnowledgeScreen = lazyRouteComponent(() => import("./routes/knowledge/KnowledgeScreen"), "KnowledgeScreen");
const ModelsSettings = lazyRouteComponent(() => import("./routes/settings/models/ModelsSettings"), "ModelsSettings");
const TablesScreen = lazyRouteComponent(() => import("./routes/tables/TablesScreen"), "TablesScreen");
const VariablesScreen = lazyRouteComponent(() => import("./routes/variables/VariablesScreen"), "VariablesScreen");
const CompareScreen = lazyRouteComponent(() => import("./routes/versions/CompareScreen"), "CompareScreen");
const VersionsScreen = lazyRouteComponent(() => import("./routes/versions/VersionsScreen"), "VersionsScreen");
const ApiKeys = lazyRouteComponent(() => import("./routes/workspace/ApiKeys"), "ApiKeys");
const General = lazyRouteComponent(() => import("./routes/workspace/General"), "General");
const Home = lazyRouteComponent(() => import("./routes/workspace/Home"), "Home");
const Members = lazyRouteComponent(() => import("./routes/workspace/Members"), "Members");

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
export const AUTH_NOTICES = ["password-updated", "email-verified", "signed-out", "session-expired"] as const;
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

const workspaceRoute = createRoute({ getParentRoute: () => rootRoute, path: "/w/$workspaceId" });

const homeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  component: function HomeRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <Home workspaceId={workspaceId} />}</RequireSession>;
  },
});

/** One bot: loads its draft once for the canvas and the Variables screen (BotLayout). */
const botRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/b/$botId",
  component: function BotRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <RequireSession>{() => <BotLayout key={botId} workspaceId={workspaceId} botId={botId} />}</RequireSession>;
  },
});

const botCanvasRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/",
  component: function BotCanvasRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <BotCanvas workspaceId={workspaceId} botId={botId} />;
  },
});

const botVariablesRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/variables",
  component: function BotVariablesRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <VariablesScreen workspaceId={workspaceId} botId={botId} />;
  },
});

/** Versions (task 7.5, design system §5.8): the list, and Compare for one version. */
const botVersionsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/versions",
  component: function BotVersionsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    return <VersionsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

const versionCompareRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/versions/$versionId",
  component: function VersionCompareRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    const { botId } = botRoute.useParams();
    const { versionId } = useParams({ strict: false }) as { versionId: string };
    return <CompareScreen key={versionId} workspaceId={workspaceId} botId={botId} versionId={versionId} />;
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

const conversationsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/conversations",
  component: function ConversationsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <ConversationsScreen workspaceId={workspaceId} botId={botId} />;
  },
});

const evalsRoute = createRoute({
  getParentRoute: () => botRoute,
  path: "/evals",
  component: function EvalsRoute() {
    const { workspaceId, botId } = botRoute.useParams();
    return <EvalsScreen workspaceId={workspaceId} botId={botId} />;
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

/** Settings → Models (task 6.2): provider keys and the default models. */
const modelsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/settings/models",
  component: function ModelsRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <RequireSession>{() => <ModelsSettings workspaceId={workspaceId} />}</RequireSession>;
  },
});

const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/__gallery",
  component: () => (
    <AppShell title="Gallery">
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
    inviteRoute,
    workspaceRoute.addChildren([
      homeRoute,
      botRoute.addChildren([
        botCanvasRoute,
        botVariablesRoute,
        botVersionsRoute,
        versionCompareRoute,
        botConnectionsRoute,
        knowledgeRoute,
        tablesRoute,
        conversationsRoute,
        evalsRoute,
        tableDetailRoute,
        knowledgeDetailRoute,
        connectionSetupRoute,
        connectionDeliveriesRoute,
        connectionTestRoute,
      ]),
      settingsIndexRoute,
      generalRoute,
      membersRoute,
      apiKeysRoute,
      modelsRoute,
    ]),
    galleryRoute,
    errorPreviewRoute,
  ]),
  defaultNotFoundComponent: NotFoundState,
  defaultErrorComponent: () => <ErrorState />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
