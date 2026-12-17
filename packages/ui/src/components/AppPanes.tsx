import type { ReactNode } from "react";
import { type PaneEdge, type PaneSpec, paneStyle, ResizeHandle } from "./Resizer";

/**
 * The workspace app frame (ADR-119 §1): full-height columns for screens a person keeps open all
 * day (Inbox, Deals, Contacts, Tasks). It replaces the dashboard page inside the content area: the
 * page does not scroll, each pane scrolls on its own. Widths come from the app (kept per person with
 * `usePaneSize`); this file only lays them out. No data fetching (CLAUDE.md §4).
 */
export function AppPanes({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="wk-app-panes" aria-label={label}>
      {children}
    </section>
  );
}

/** The heading row of a pane: a title, an optional count and actions at the inline end. */
export function PaneHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  return (
    <header className="wk-app-pane__header">
      <h2 className="wk-app-pane__title">{title}</h2>
      {actions ? <div className="wk-app-pane__actions">{actions}</div> : null}
    </header>
  );
}

interface SizedPane {
  /** A fixed-width pane: its size, its limits, and the handle on the edge facing the flexible pane. */
  size: number;
  spec: PaneSpec;
  edge: PaneEdge;
  resizeLabel: string;
  onResize: (size: number) => void;
  onCommit: (size: number) => void;
  /** Folded to a strip; the app draws the strip (usually a button that opens it again). */
  collapsed?: boolean;
  strip?: ReactNode;
  onCollapse?: () => void;
}

/**
 * One column. Without `sized` it is the flexible pane that takes the remaining width. `tone`
 * "subtle" is the quieter surface of a navigation pane (the inbox views), so the eye lands on the
 * list and the conversation first.
 */
export function AppPane({
  id,
  label,
  sized,
  tone = "surface",
  hideBelow,
  children,
}: {
  id: string;
  label: string;
  sized?: SizedPane;
  tone?: "surface" | "subtle";
  /**
   * Below this breakpoint the pane gives way: `roomy` 1536, `wide` 1280, `medium` 960. A screen
   * can raise it while a record is open, so the record keeps a readable width.
   */
  hideBelow?: "roomy" | "wide" | "medium" | undefined;
  children: ReactNode;
}) {
  if (!sized) {
    return (
      <section id={id} className="wk-app-pane wk-app-pane--flex" data-tone={tone} aria-label={label}>
        {children}
      </section>
    );
  }
  if (sized.collapsed) {
    return (
      <section id={id} className="wk-app-pane wk-app-pane--strip" data-tone={tone} aria-label={label}>
        {sized.strip}
      </section>
    );
  }
  return (
    <section
      id={id}
      className="wk-app-pane"
      data-tone={tone}
      data-edge={sized.edge}
      data-hide-below={hideBelow}
      aria-label={label}
      style={paneStyle(sized.size, sized.spec)}
    >
      {children}
      <ResizeHandle
        edge={sized.edge}
        size={sized.size}
        spec={sized.spec}
        label={sized.resizeLabel}
        controls={id}
        onResize={sized.onResize}
        onCommit={sized.onCommit}
        onCollapse={sized.onCollapse}
      />
    </section>
  );
}

/** The part of a pane that scrolls; headers and footers stay put around it. */
export function PaneScroll({ children, label }: { children: ReactNode; label?: string }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll region must be reachable by keyboard
    <section className="wk-app-pane__scroll wk-scroll" tabIndex={0} aria-label={label}>
      {children}
    </section>
  );
}
