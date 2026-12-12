import type { ReactNode } from "react";

/**
 * The dashboard frame (ADR-092 §1): a dark, labelled navigation column on the start side and the
 * content beside it. The active row takes the canvas colour and runs into the content edge with two
 * concave corners (the notch); the stylesheet draws them, so a row only has to be marked current.
 *
 * Rows are the app's own links (each router has its own `Link`): give them `FRAME_ITEM` and
 * `aria-current="page"` when active, and put a `FrameItemBody` inside. Nothing here fetches data.
 */
export function DashboardFrame({ nav, children }: { nav?: ReactNode; children: ReactNode }) {
  return (
    <div className="wk-frame">
      {nav}
      <div className="wk-frame__content">{children}</div>
    </div>
  );
}

export function FrameNav({
  label,
  collapsed = false,
  brand,
  top,
  footer,
  children,
}: {
  /** The accessible name of the navigation (for example "Studio" or "Back Office"). */
  label: string;
  collapsed?: boolean;
  /** The brand row: the mark, the name and, where the app has one, the collapse control. */
  brand: ReactNode;
  /** Under the brand: the workspace switcher or the operator's environment. */
  top?: ReactNode;
  /** The person, their role and their menu. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside className="wk-frame-nav" data-collapsed={collapsed ? "true" : undefined}>
      <div className="wk-frame-nav__brand">{brand}</div>
      {top ? <div className="wk-frame-nav__top">{top}</div> : null}
      <nav className="wk-frame-nav__rows wk-scroll" aria-label={label}>
        {children}
      </nav>
      {footer ? <div className="wk-frame-nav__foot">{footer}</div> : null}
    </aside>
  );
}

/** A labelled group of rows. Collapsed, the label becomes a short rule so groups stay apart. */
export function FrameGroup({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="wk-frame-group">
      {label ? (
        <span className="wk-frame-group__label" aria-hidden="true">
          {label}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** Class for a navigation row (a link or a button). Mark the current one with aria-current="page". */
export const FRAME_ITEM = "wk-frame-item";
/** Class for the dark cards in the column: the workspace switcher and the person. */
export const FRAME_CARD = "wk-frame-card";

/** A row's icon and label. Collapsed, the label stays for screen readers and becomes the tooltip. */
export function FrameItemBody({
  icon,
  label,
  collapsed = false,
  trailing,
}: {
  icon: ReactNode;
  label: string;
  collapsed?: boolean;
  /** A count or a status after the label, hidden when collapsed. */
  trailing?: ReactNode;
}) {
  return (
    <>
      <span className="wk-frame-item__icon" aria-hidden="true">
        {icon}
      </span>
      {collapsed ? (
        <span className="sr-only">{label}</span>
      ) : (
        <>
          <span className="wk-frame-item__label" dir="auto">
            {label}
          </span>
          {trailing ? <span className="wk-frame-item__trailing">{trailing}</span> : null}
        </>
      )}
    </>
  );
}

/** Initials for an avatar or a workspace tile: the first letters of the first two words, any script. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    words
      .slice(0, 2)
      .map((w) => Array.from(w)[0] ?? "")
      .join("")
      .toUpperCase() || "?"
  );
}

/** The square with a workspace's or a person's initials, in the column or on a page. */
export function Monogram({ name, shape = "square" }: { name: string; shape?: "square" | "round" }) {
  return (
    <span className={`wk-monogram ${shape === "round" ? "wk-monogram--round" : ""}`} aria-hidden="true">
      {name.trim() ? initials(name) : null}
    </span>
  );
}
