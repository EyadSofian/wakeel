// The root route, with the one Suspense boundary, and `/`, which sends each visitor where they belong.
import { createRootRoute, createRoute, Navigate, Outlet } from "@tanstack/react-router";
import { Suspense } from "react";
import { useSession, useWorkspaces } from "../../api/queries";
import { ErrorState, NotFoundState } from "../../shell/States";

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

export const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Landing });
