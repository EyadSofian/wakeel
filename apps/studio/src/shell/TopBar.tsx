import { useFrameUtilities } from "@wakeel/ui";
import type { ReactNode } from "react";

/**
 * The context bar (ADR-089): where you are as a breadcrumb, and the screen's own actions on the end
 * side. The sidebar's collapse control lives in the sidebar, as in the reference. ADR-101: the
 * frame's own controls (theme, language, the person's menu) close the bar, after a hairline, in the
 * same corner as on every other page.
 */
export function TopBar({ title, actions }: { title?: ReactNode; actions?: ReactNode }) {
  const utilities = useFrameUtilities();
  return (
    <header className="wk-topbar flex h-topbar shrink-0 items-center gap-5 border-b border-hairline bg-surface px-7">
      <div className="flex min-w-0 flex-1 items-center gap-3 truncate text-body text-secondary">{title}</div>
      {actions ? <div className="flex shrink-0 items-center gap-4">{actions}</div> : null}
      {utilities ? (
        <>
          {actions ? <span className="wk-utilities-rule h-7 border-s border-hairline" aria-hidden="true" /> : null}
          {utilities}
        </>
      ) : null}
    </header>
  );
}
