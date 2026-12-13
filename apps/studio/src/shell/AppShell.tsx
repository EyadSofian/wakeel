import { DashboardFrame, FrameUtilitiesProvider } from "@wakeel/ui";
import { type ReactNode, useEffect } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { StudioUtilities } from "./Utilities";
import { setNavHidden, useInFrame } from "./WorkspaceFrame";

/**
 * ADR-092: the shared dashboard frame — the dark labelled column, then the content. Screens that
 * are workspaces (Build, Test, an agent loading) keep ADR-089's top bar; the other screens draw
 * their own `DashboardHeader` inside the content and pass `bar={false}`. No route key or animation
 * wrapper remounts the editor's state.
 *
 * Inside `/w/$workspaceId` the frame is the route's own (`WorkspaceFrame`), mounted once, and this
 * draws only the page's content; outside it (not found, errors before a workspace) it draws the
 * whole frame itself.
 */
export function AppShell({
  title,
  actions,
  workspaceId,
  botId,
  panel,
  inspector,
  sidebar = true,
  bar = true,
  dock,
  children,
}: {
  /**
   * A floating control kept in its own band under the scrolling content (the home's view switcher),
   * so it never covers a card at any scroll position, width or direction.
   */
  dock?: ReactNode;
  /** Off while Build's canvas is full screen (ADR-089). */
  sidebar?: boolean;
  /** ADR-089's context bar; off on screens with a `DashboardHeader`. */
  bar?: boolean;
  title?: ReactNode;
  actions?: ReactNode;
  /** Kept for callers; the sidebar works out the active page from the route (ADR-080). */
  active?: string;
  /** The workspace the screen is in, for the rail's links. */
  workspaceId?: string;
  /** The bot the screen is in; its destinations in the rail become links. */
  botId?: string;
  /** Resource panel docked between the rail and the screen (node library, lists). */
  panel?: ReactNode;
  /** Inspector docked on the end side. */
  inspector?: ReactNode;
  children: ReactNode;
}) {
  const inFrame = useInFrame();
  useEffect(() => {
    if (!inFrame) return;
    setNavHidden(!sidebar);
    return () => setNavHidden(false);
  }, [inFrame, sidebar]);
  const main = (
    // Rises into place without fading: the content is never see-through over the canvas.
    <main className="wk-screen-enter wk-scroll min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
  );
  const content = (
    <>
      {bar ? <TopBar title={title} actions={actions} /> : null}
      <div className="flex min-h-0 flex-1">
        {panel}
        {dock ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {main}
            {dock}
          </div>
        ) : (
          main
        )}
        {inspector}
      </div>
    </>
  );
  if (inFrame) return content;
  return (
    <DashboardFrame
      nav={
        sidebar ? (
          <Sidebar
            {...(workspaceId === undefined ? {} : { workspaceId })}
            {...(botId === undefined ? {} : { botId })}
          />
        ) : undefined
      }
    >
      <FrameUtilitiesProvider value={<StudioUtilities />}>{content}</FrameUtilitiesProvider>
    </DashboardFrame>
  );
}
