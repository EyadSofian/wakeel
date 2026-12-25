import { createRoute, createRouter, lazyRouteComponent } from "@tanstack/react-router";
import {
  agentSettingsRoute,
  botConnectionsRoute,
  botRoute,
  buildRoute,
  connectionDeliveriesRoute,
  connectionSetupRoute,
  connectionTestRoute,
  knowledgeDetailRoute,
  knowledgeRoute,
  runsRoute,
  tableDetailRoute,
  tablesRoute,
  testRoute,
  versionsRoute,
  webChatRoute,
} from "./routes/route-tree/agent";
import {
  billingWelcomeRoute,
  forgotPasswordRoute,
  inviteRoute,
  newWorkspaceRoute,
  resetPasswordRoute,
  securityRoute,
  signInRoute,
  signUpRoute,
  verifyEmailRoute,
} from "./routes/route-tree/auth";
import { indexRoute, rootRoute } from "./routes/route-tree/root";
import {
  agencyRoute,
  apiKeysRoute,
  auditRoute,
  billingRoute,
  channelsRoute,
  contactsRoute,
  dealsRoute,
  generalRoute,
  homeRoute,
  inboxRoute,
  integrationsRoute,
  membersRoute,
  modelsRoute,
  newAgentRoute,
  pipelinesRoute,
  settingsIndexRoute,
  tasksRoute,
  ticketsRoute,
  usageRoute,
  workspaceRoute,
} from "./routes/route-tree/workspace";
import { AppShell } from "./shell/AppShell";
import { ErrorState, NotFoundState } from "./shell/States";

/*
 * The route definitions live in routes/route-tree/: the screens as lazy route components, the root,
 * the routes outside a workspace, the workspace's own pages and one agent's pages. This file
 * assembles the tree and keeps the names the rest of the Studio imports from here.
 */
export { AUTH_NOTICES, type AuthNotice } from "./routes/route-tree/auth";
export { preloadScreens } from "./routes/route-tree/screens";

/**
 * The review routes (`/__gallery`, `/__gallery/error`) exist for development and the screenshot
 * review only (design system §8). The condition is written inline so the build folds it: a
 * production build (the Dockerfile sets no flag) carries neither the routes nor the gallery chunk.
 * The screenshot server builds with `VITE_STUDIO_REVIEW=true` (playwright.config.ts).
 */
const REVIEW = import.meta.env.DEV || import.meta.env.VITE_STUDIO_REVIEW === "true";

/** The component gallery is a development tool, never shown to customers, so its title is not translated. */
const GALLERY_TITLE = "Gallery";

function reviewRoutes() {
  const Gallery = lazyRouteComponent(() => import("./routes/Gallery"), "Gallery");
  return [
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/__gallery",
      component: () => (
        <AppShell title={GALLERY_TITLE}>
          <Gallery />
        </AppShell>
      ),
    }),
    // Renders the error state so the review loop can shoot it.
    createRoute({
      getParentRoute: () => rootRoute,
      path: "/__gallery/error",
      loader: () => {
        throw new Error("Error state preview");
      },
    }),
  ];
}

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
    billingWelcomeRoute,
    workspaceRoute.addChildren([
      homeRoute,
      newAgentRoute,
      botRoute.addChildren([
        buildRoute,
        testRoute,
        runsRoute,
        versionsRoute,
        agentSettingsRoute,
        webChatRoute,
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
      integrationsRoute,
      auditRoute,
      billingRoute,
      usageRoute,
      inboxRoute,
      contactsRoute,
      channelsRoute,
      dealsRoute,
      tasksRoute,
      ticketsRoute,
      pipelinesRoute,
    ]),
    ...(REVIEW ? reviewRoutes() : []),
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
