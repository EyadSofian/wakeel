import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/**
 * ADR-080: the labelled sidebar, then the context bar and the screen with its docked panels.
 * No route key or animation wrapper remounts the editor's state.
 */
export function AppShell({
  title,
  actions,
  workspaceId,
  botId,
  panel,
  inspector,
  sidebar = true,
  children,
}: {
  /** Off while Build's canvas is full screen (ADR-089). */
  sidebar?: boolean;
  title: ReactNode;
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
  return (
    <div className="flex h-dvh bg-canvas text-primary">
      {sidebar ? (
        <Sidebar {...(workspaceId === undefined ? {} : { workspaceId })} {...(botId === undefined ? {} : { botId })} />
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} actions={actions} />
        <div className="flex min-h-0 flex-1">
          {panel}
          <main className="wk-screen-enter min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
          {inspector}
        </div>
      </div>
    </div>
  );
}
