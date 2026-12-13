import { PANES, paneStyle, ResizeHandle } from "@wakeel/ui";
import type { ReactNode } from "react";
import { usePane } from "./use-pane";

/**
 * The panel a list opens beside itself (a run, a version, a conversation): AppShell's `inspector`
 * slot, with a title row and a close button. One markup for every list page, so their panels line
 * up, close the same way and resize the same way (ADR-101): each remembers its own width per person.
 */
export function SidePanel({
  pane,
  label,
  title,
  closeLabel,
  resizeLabel,
  onClose,
  actions,
  children,
}: {
  /** The remembered size's name, and the element id the resize handle controls ("runs-run"). */
  pane: string;
  /** The landmark's name for assistive technology, usually the kind of thing shown ("Run"). */
  label: string;
  title: ReactNode;
  closeLabel: string;
  /** The resize handle's name ("Resize the run"). */
  resizeLabel: string;
  onClose: () => void;
  /** Buttons beside Close, for what can be done to the thing shown. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const size = usePane(pane, PANES.run);
  return (
    <aside
      id={pane}
      aria-label={label}
      className="wk-pane-end flex flex-col border-s border-hairline bg-surface"
      style={paneStyle(size.size, size.spec)}
    >
      <ResizeHandle
        edge="inline-start"
        size={size.size}
        spec={size.spec}
        label={resizeLabel}
        controls={pane}
        onResize={size.resize}
        onCommit={size.commit}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-6 py-4">
          <h2 className="min-w-0 truncate text-body font-semibold text-primary">{title}</h2>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm px-3 py-2 text-small text-secondary hover:bg-subtle hover:text-primary"
            >
              {closeLabel}
            </button>
          </div>
        </div>
        <div className="flex flex-col gap-6 px-6 py-5">{children}</div>
      </div>
    </aside>
  );
}
