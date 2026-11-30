import { BRAND } from "@wakeel/config/brand";
import type { ReactNode } from "react";
import { SignOut } from "./SignOut";
import { ThemeToggle } from "./ThemeToggle";

/**
 * ADR-065: an opaque context bar aligned with the work surface; actions retain their existing roles.
 */
export function TopBar({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <header className="wk-dashboard-topbar flex h-topbar shrink-0 items-center gap-6 border-b border-hairline px-8">
      <span className="wk-dashboard-wordmark text-title font-semibold">{BRAND.name}</span>
      <span aria-hidden="true" className="h-control-sm border-s border-hairline" />
      <div className="min-w-0 flex-1 truncate text-body font-medium text-primary">{title}</div>
      <ThemeToggle />
      <SignOut />
      {actions ? <div className="flex items-center gap-4">{actions}</div> : null}
    </header>
  );
}
