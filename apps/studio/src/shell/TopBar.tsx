import { SidebarSimple } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useSidebarCollapsed } from "./Sidebar";

/**
 * ADR-080: the context bar. The sidebar toggle, where you are (a breadcrumb), and the screen's own
 * actions on the end side.
 */
export function TopBar({
  title,
  actions,
  scope = "workspace",
}: {
  title: ReactNode;
  actions?: ReactNode;
  scope?: "workspace" | "agent";
}) {
  const [collapsed, toggle] = useSidebarCollapsed(scope);
  return (
    <header className="flex h-topbar shrink-0 items-center gap-5 border-b border-hairline bg-canvas px-7">
      <button
        type="button"
        onClick={toggle}
        aria-label={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
        title={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
        className="flex size-control items-center justify-center rounded-md text-secondary transition-colors hover:bg-subtle hover:text-primary"
      >
        <SidebarSimple className="size-icon-lg" aria-hidden="true" />
      </button>
      <span aria-hidden="true" className="h-icon-lg border-s border-hairline" />
      <div className="flex min-w-0 flex-1 items-center gap-3 truncate text-body text-secondary">{title}</div>
      {actions ? <div className="flex shrink-0 items-center gap-4">{actions}</div> : null}
    </header>
  );
}
