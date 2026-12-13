import { createBrowserHistory, createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import { Admins } from "./screens/Admins";
import { Audit } from "./screens/Audit";
import { Overview } from "./screens/Overview";
import { Integrations, Settings } from "./screens/Pending";
import { PlanDetail } from "./screens/plans/PlanDetail";
import { PlansList } from "./screens/plans/PlansList";
import { SubscriptionsList } from "./screens/subscriptions/SubscriptionsList";
import { UserDetail } from "./screens/UserDetail";
import { Users } from "./screens/Users";
import { WorkspaceDetail } from "./screens/WorkspaceDetail";
import { Workspaces } from "./screens/Workspaces";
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

const rootRoute = createRootRoute({ component: Shell });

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
