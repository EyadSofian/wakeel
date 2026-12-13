import type { ReactNode } from "react";

/**
 * The panel a list opens beside itself (a run, a version, a conversation): AppShell's `inspector`
 * slot, at the inspector's width, with a title row and a close button. One markup for every list
 * page, so their panels line up and close the same way.
 */
export function SidePanel({
  label,
  title,
  closeLabel,
  onClose,
  actions,
  children,
}: {
  /** The landmark's name for assistive technology, usually the kind of thing shown ("Run"). */
  label: string;
  title: ReactNode;
  closeLabel: string;
  onClose: () => void;
  /** Buttons beside Close, for what can be done to the thing shown. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className="flex w-inspector-max shrink-0 flex-col overflow-y-auto border-s border-hairline bg-surface"
    >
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
    </aside>
  );
}
