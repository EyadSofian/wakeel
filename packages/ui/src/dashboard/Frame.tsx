import { type ReactNode, useLayoutEffect, useRef } from "react";

/**
 * The dashboard frame (ADR-092 §1): a dark, labelled navigation column on the start side and the
 * content beside it. The current row sits on the notch: one canvas-coloured tab with two concave
 * corners that runs into the content edge and glides from row to row (`useGlidingNotch`), so a row
 * only has to be marked current.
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
  children,
}: {
  /** The accessible name of the navigation (for example "Studio" or "Back Office"). */
  label: string;
  collapsed?: boolean;
  /** The brand row: the mark, the name and, where the app has one, the collapse control. */
  brand?: ReactNode;
  /** Under the brand: the workspace switcher or the operator's environment. */
  top?: ReactNode;
  children: ReactNode;
}) {
  const rows = useRef<HTMLElement>(null);
  const notch = useRef<HTMLSpanElement>(null);
  useGlidingNotch(rows, notch);
  return (
    <aside className="wk-frame-nav" data-collapsed={collapsed ? "true" : undefined}>
      {brand ? <div className="wk-frame-nav__brand">{brand}</div> : null}
      {top ? <div className="wk-frame-nav__top">{top}</div> : null}
      <nav ref={rows} className="wk-frame-nav__rows" aria-label={label}>
        <span ref={notch} className="wk-frame-notch" data-hidden="true" aria-hidden="true" />
        {children}
      </nav>
    </aside>
  );
}

/** A row is current when the router or the app marks it so (TanStack sets both on an active link). */
const CURRENT_ROW = '[aria-current="page"], [data-status="active"]';

/**
 * The notch is one element that glides from the old row to the new one (Eyad, 2026-12-13: "it must
 * glide, not cut"). It follows the current row's offset: when the current row changes it moves over
 * `--motion-drawer`; when the same row only shifts (first paint, the column collapsing, a group
 * appearing, a resize) it moves at once, so it never glides in from a stale place. With no current
 * row (between two routes) it stays where it is; with none ever, it stays hidden.
 */
export function useGlidingNotch(
  rowsRef: { readonly current: HTMLElement | null },
  notchRef: { readonly current: HTMLElement | null },
): void {
  useLayoutEffect(() => {
    const rows = rowsRef.current;
    const notch = notchRef.current;
    if (!rows || !notch) return;
    let current: HTMLElement | null = null;
    const place = () => {
      const active = rows.querySelector<HTMLElement>(CURRENT_ROW);
      if (!active) return;
      const glide = current !== null && current !== active && current.isConnected;
      notch.toggleAttribute("data-instant", !glide);
      // Measured against the column, not `offsetTop`: a row's offset parent can be its group
      // (collapsed groups are positioned to draw their divider), which would misplace the notch.
      const y = active.getBoundingClientRect().top - rows.getBoundingClientRect().top + rows.scrollTop;
      notch.style.setProperty("--wk-notch-y", `${y}px`);
      delete notch.dataset["hidden"];
      current = active;
    };
    place();
    // Both observers place it in the same frame: a resize observer runs after layout and before
    // paint, so the notch never trails its row while the column collapses or a group appears.
    const marks = new MutationObserver(place);
    marks.observe(rows, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-current", "data-status"],
    });
    const size = new ResizeObserver(place);
    size.observe(rows);
    for (const row of rows.children) size.observe(row);
    return () => {
      marks.disconnect();
      size.disconnect();
    };
  }, [rowsRef, notchRef]);
}

/**
 * The switch between an app's sides (ADR-135), under the workspace card: links the app owns, each
 * with `FRAME_SIDE` and a `FrameSideBody`, the current one marked with `aria-current`.
 */
export function FrameSides({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav className="wk-frame-sides" aria-label={label}>
      {children}
    </nav>
  );
}

/** Class for one side's link in `FrameSides`. */
export const FRAME_SIDE = "wk-frame-side";

/** A side's icon, name and what waits there: a number, or a dot when the column is collapsed. */
export function FrameSideBody({
  icon,
  label,
  collapsed = false,
  count,
}: {
  icon: ReactNode;
  label: string;
  collapsed?: boolean;
  /** `shown` is the number as drawn; `words` says it to a screen reader. */
  count?: { shown: string; words: string };
}) {
  return (
    <>
      <span className="wk-frame-side__icon" aria-hidden="true">
        {icon}
      </span>
      <span className={collapsed ? "sr-only" : "wk-frame-side__label"}>{label}</span>
      {count ? (
        <>
          <span className={collapsed ? "wk-frame-side__dot" : "wk-frame-side__count"} aria-hidden="true">
            {collapsed ? null : count.shown}
          </span>
          <span className="sr-only">{count.words}</span>
        </>
      ) : null}
    </>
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
          {/* The label's own direction is isolated (a name can be Arabic on an English page) while it
              keeps the row's alignment. */}
          <span className="wk-frame-item__label">
            <bdi dir="auto">{label}</bdi>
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
    <span className={`wk-monogram ${shape === "round" ? "wk-monogram--round" : ""}`} dir="auto" aria-hidden="true">
      {name.trim() ? initials(name) : null}
    </span>
  );
}
