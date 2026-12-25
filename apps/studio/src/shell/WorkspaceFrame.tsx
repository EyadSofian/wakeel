import { Navigate, Outlet, useLocation, useParams } from "@tanstack/react-router";
import { DashboardFrame, DashboardPage, FrameUtilitiesProvider, Skeleton, useIdleCallback } from "@wakeel/ui";
import { createContext, lazy, type ReactNode, Suspense, useContext, useSyncExternalStore } from "react";
import { useWorkspace } from "../api/queries";
import { useT } from "../i18n";
import { RequireSession } from "./RequireSession";
import { Sidebar } from "./Sidebar";
import { SIDE_HOME, sideOf, sidesOpen } from "./sides";
import { StudioUtilities } from "./Utilities";
import { usePhone } from "./use-phone";

const PhoneNav = lazy(() => import("./PhoneNav").then((m) => ({ default: m.PhoneNav })));

/**
 * The workspace's frame, mounted once for every page under `/w/$workspaceId` (ADR-092; Eyad,
 * 2026-12-13: "the page flashes white between tabs"). The column and the canvas stay on screen
 * while pages change: only the content inside swaps, so there is never a frame without them and
 * the column keeps its state. A page's code that is still loading suspends inside the frame, not
 * above it.
 */
const InFrame = createContext(false);

/** Whether the page renders inside the persistent frame (then `AppShell` draws content only). */
export function useInFrame(): boolean {
  return useContext(InFrame);
}

/** Build's full-screen canvas hides the column without unmounting the frame (ADR-089). */
const listeners = new Set<() => void>();
let navHidden = false;
export function setNavHidden(hidden: boolean): void {
  if (navHidden === hidden) return;
  navHidden = hidden;
  for (const notify of listeners) notify();
}
function useNavHidden(): boolean {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => navHidden,
    () => false,
  );
}

/** What the content area shows while a page's code is still arriving: the page's shape, not a void. */
function PageSkeleton() {
  const t = useT();
  return (
    <div
      className="min-h-0 flex-1 overflow-hidden"
      role="status"
      aria-busy="true"
      aria-label={t("workspace.frame.loading")}
    >
      <DashboardPage>
        <Skeleton className="h-6 w-12" />
        <Skeleton className="h-4 w-11" />
        <div className="grid grid-cols-3 gap-7">
          <Skeleton className="h-hero-tile w-full" />
          <Skeleton className="h-hero-tile w-full" />
          <Skeleton className="h-hero-tile w-full" />
        </div>
      </DashboardPage>
    </div>
  );
}

/**
 * ADR-136: a page on a side the member may not open sends them to the side they may, whether they
 * typed the address or followed an old link. Without it every request on the page would be refused.
 */
function OpenSide({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const path = useLocation({ select: (l) => l.pathname });
  const open = sidesOpen(useWorkspace(workspaceId).data?.permissions);
  const side = sideOf(path);
  const home = open[0];
  if (side && home && !open.includes(side)) {
    return <Navigate to={SIDE_HOME[home]} params={{ workspaceId }} replace />;
  }
  return children;
}

export function WorkspaceFrame({ workspaceId, preload }: { workspaceId: string; preload?: () => void }) {
  const params = useParams({ strict: false }) as { botId?: string };
  const hidden = useNavHidden();
  const phone = usePhone();
  const at = { workspaceId, ...(params.botId === undefined ? {} : { botId: params.botId }) };
  useIdleCallback(preload);
  return (
    <RequireSession>
      {() => (
        <DashboardFrame
          nav={
            hidden ? undefined : phone ? (
              <Suspense fallback={<div className="wk-phone-bar" />}>
                <PhoneNav {...at} />
              </Suspense>
            ) : (
              <Sidebar {...at} />
            )
          }
        >
          <InFrame.Provider value={true}>
            <FrameUtilitiesProvider value={<StudioUtilities />}>
              <Suspense fallback={<PageSkeleton />}>
                <OpenSide workspaceId={workspaceId}>
                  <Outlet />
                </OpenSide>
              </Suspense>
            </FrameUtilitiesProvider>
          </InFrame.Provider>
        </DashboardFrame>
      )}
    </RequireSession>
  );
}
