import type { ReactNode } from "react";
import { LeftRail } from "./LeftRail";
import { TopBar } from "./TopBar";

/**
 * ADR-065: a full-height navigation spine, then the context bar and existing workspace panels.
 * No route key or animation wrapper remounts the editor's state.
 */
export function AppShell({
  title,
  actions,
  active,
  workspaceId,
  botId,
  panel,
  inspector,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  /** Left rail destination this screen belongs to. */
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
    <div className="wk-dashboard-shell flex h-dvh text-primary">
      <LeftRail
        {...(active === undefined ? {} : { active })}
        {...(workspaceId === undefined ? {} : { workspaceId })}
        {...(botId === undefined ? {} : { botId })}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} actions={actions} />
        <div className="flex min-h-0 flex-1">
          {panel}
          <main className="min-h-0 min-w-0 flex-1 overflow-auto">{children}</main>
          {inspector}
        </div>
      </div>
    </div>
  );
}
