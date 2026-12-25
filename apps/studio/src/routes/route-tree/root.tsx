// The root route, with the one Suspense boundary, and `/`, which sends each visitor where they belong.
import { createRootRoute, createRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Suspense } from "react";
import { useBillingClaim } from "../../api/billing";
import { useSession, useWorkspaces } from "../../api/queries";
import { ErrorState, NotFoundState } from "../../shell/States";
import { landingSide, lastSide, SIDE_HOME } from "../../shell/sides";

/** One boundary for every lazily-loaded screen. Blank, because a flash of spinner is worse. */
export const rootRoute = createRootRoute({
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

/**
 * `/`: signed out → sign in; a purchase paid in this browser and not yet given to a workspace → the
 * welcome page that finishes it; no workspace yet → create one; otherwise the first workspace, on
 * the side the person used last (ADR-135 §4).
 *
 * The purchase check is here, not only behind a redirect parameter, because Google sign-in and the
 * email-confirmation link both come back to `/` (ADR-106 amendment 9). A failed check is ignored:
 * it must never keep someone out of their workspace.
 */
function Landing() {
  const session = useSession();
  const signedIn = session.data != null;
  const workspaces = useWorkspaces(signedIn);
  const claim = useBillingClaim(signedIn, false, false);
  if (session.isPending) return null;
  if (session.isError) return <ErrorState />;
  if (session.data === null) return <Navigate to="/sign-in" replace />;
  if (claim.isPending) return null;
  if (claim.data?.state === "waiting" || claim.data?.state === "ready") {
    return <Navigate to="/billing/welcome" replace />;
  }
  if (workspaces.isPending) return null;
  if (workspaces.isError) return <ErrorState />;
  const first = workspaces.data[0];
  if (!first) return <Navigate to="/new" replace />;
  return (
    <Navigate
      to={SIDE_HOME[landingSide(lastSide(), first.role, first.access)]}
      params={{ workspaceId: first.id }}
      replace
    />
  );
}

export const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Landing });
