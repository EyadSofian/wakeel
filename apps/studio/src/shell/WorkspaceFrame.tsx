import { Outlet, useParams } from "@tanstack/react-router";
import { DashboardFrame, DashboardPage, FrameUtilitiesProvider, Skeleton } from "@wakeel/ui";
import { createContext, Suspense, useContext, useEffect, useSyncExternalStore } from "react";
import { RequireSession } from "./RequireSession";
import { Sidebar } from "./Sidebar";
import { StudioUtilities } from "./Utilities";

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
  return (
    <div className="min-h-0 flex-1 overflow-hidden" role="status" aria-busy="true" aria-label="Loading the page">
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

export function WorkspaceFrame({ workspaceId, preload }: { workspaceId: string; preload?: () => void }) {
  const params = useParams({ strict: false }) as { botId?: string };
  const hidden = useNavHidden();
  useEffect(() => {
    if (!preload) return;
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => preload());
    return () => cancel(id);
  }, [preload]);
  return (
    <RequireSession>
      {() => (
        <DashboardFrame
          nav={
            hidden ? undefined : (
              <Sidebar workspaceId={workspaceId} {...(params.botId === undefined ? {} : { botId: params.botId })} />
            )
          }
        >
          <InFrame.Provider value={true}>
            <FrameUtilitiesProvider value={<StudioUtilities />}>
              <Suspense fallback={<PageSkeleton />}>
                <Outlet />
              </Suspense>
            </FrameUtilitiesProvider>
          </InFrame.Provider>
        </DashboardFrame>
      )}
    </RequireSession>
  );
}
