import {
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { Shell } from "./shell/Shell";

/**
 * Routes for the Back Office.
 *
 * `basepath: "/admin"` because the application is served there on the Studio's origin (ADR-078
 * §10), which is what keeps the session cookie first-party and the existing CSRF and origin checks
 * working.
 *
 * The root renders `Shell`, which gates on what the server says this administrator may do. Routes
 * are not individually guarded here on purpose: a client-side guard is a suggestion, and every
 * screen's data comes from a route that re-checks its permission on the server.
 */

/*
 * Every screen loads with its route (ADR-102 §2), so the first page an administrator opens does not
 * download the other eleven, or the chart and animation code only some of them use. Once the shell
 * is up, the rest are fetched in the browser's idle time, so moving between modules never waits.
 */
const Overview = lazyRouteComponent(() => import("./screens/Overview"), "Overview");
const Users = lazyRouteComponent(() => import("./screens/Users"), "Users");
const UserDetail = lazyRouteComponent(() => import("./screens/UserDetail"), "UserDetail");
const Workspaces = lazyRouteComponent(() => import("./screens/Workspaces"), "Workspaces");
const WorkspaceDetail = lazyRouteComponent(() => import("./screens/WorkspaceDetail"), "WorkspaceDetail");
const SubscriptionsList = lazyRouteComponent(
  () => import("./screens/subscriptions/SubscriptionsList"),
  "SubscriptionsList",
);
const PlansList = lazyRouteComponent(() => import("./screens/plans/PlansList"), "PlansList");
const PlanDetail = lazyRouteComponent(() => import("./screens/plans/PlanDetail"), "PlanDetail");
const Integrations = lazyRouteComponent(() => import("./screens/Pending"), "Integrations");
const Settings = lazyRouteComponent(() => import("./screens/Pending"), "Settings");
const Admins = lazyRouteComponent(() => import("./screens/Admins"), "Admins");
const Audit = lazyRouteComponent(() => import("./screens/Audit"), "Audit");

/** Fetches every screen's code; the shell calls it in idle time once the administrator is known. */
function preloadScreens(): void {
  for (const screen of [
    Overview,
    Users,
    UserDetail,
    Workspaces,
    WorkspaceDetail,
    SubscriptionsList,
    PlansList,
    PlanDetail,
    Integrations,
    Settings,
    Admins,
    Audit,
  ])
    void screen.preload?.();
}

const rootRoute = createRootRoute({ component: () => <Shell preload={preloadScreens} /> });

const overviewRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Overview });
const usersRoute = createRoute({ getParentRoute: () => rootRoute, path: "/users", component: Users });
const userRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/users/$userId",
  component: function UserRoute() {
    const { userId } = userRoute.useParams();
    return <UserDetail key={userId} userId={userId} />;
  },
});
const workspacesRoute = createRoute({ getParentRoute: () => rootRoute, path: "/workspaces", component: Workspaces });
const workspaceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/workspaces/$workspaceId",
  component: function WorkspaceRoute() {
    const { workspaceId } = workspaceRoute.useParams();
    return <WorkspaceDetail workspaceId={workspaceId} />;
  },
});
const subscriptionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/subscriptions",
  component: SubscriptionsList,
});
const plansRoute = createRoute({ getParentRoute: () => rootRoute, path: "/plans", component: PlansList });
const planRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/plans/$key",
  component: function PlanRoute() {
    const { key } = planRoute.useParams();
    return <PlanDetail key={key} planKey={key} />;
  },
});
const integrationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/integrations",
  component: Integrations,
});
const adminsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/admins", component: Admins });
const auditRoute = createRoute({ getParentRoute: () => rootRoute, path: "/audit", component: Audit });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: Settings });

const routeTree = rootRoute.addChildren([
  overviewRoute,
  usersRoute,
  userRoute,
  workspacesRoute,
  workspaceRoute,
  subscriptionsRoute,
  plansRoute,
  planRoute,
  integrationsRoute,
  adminsRoute,
  auditRoute,
  settingsRoute,
]);

export const router = createRouter({
  routeTree,
  basepath: "/admin",
  history: createBrowserHistory(),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
