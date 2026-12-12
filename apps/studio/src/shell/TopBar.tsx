import type { ReactNode } from "react";

/**
 * The context bar (ADR-089): where you are as a breadcrumb, and the screen's own actions on the end
 * side. The sidebar's collapse control lives in the sidebar, as in the reference.
 */
export function TopBar({ title, actions }: { title?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex h-topbar shrink-0 items-center gap-5 border-b border-hairline bg-surface px-7">
      <div className="flex min-w-0 flex-1 items-center gap-3 truncate text-body text-secondary">{title}</div>
      {actions ? <div className="flex shrink-0 items-center gap-4">{actions}</div> : null}
    </header>
  );
}
