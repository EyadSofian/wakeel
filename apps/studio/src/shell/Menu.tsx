import { type ReactNode, useEffect, useId, useRef, useState } from "react";

/**
 * A small anchored menu: a trigger and a panel that closes on Escape, on a click outside and after
 * an item is chosen. Items are buttons or links passed in; the panel only positions and frames them.
 */
export function Menu({
  label,
  trigger,
  children,
  align = "start",
  side = "bottom",
  triggerClassName = "",
}: {
  /** Accessible name of the trigger. */
  label: string;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "start" | "end";
  side?: "bottom" | "top";
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open ? (
        <div
          id={id}
          role="menu"
          className={`wk-menu-enter absolute z-40 flex min-w-picker flex-col gap-1 rounded-lg border border-hairline bg-surface p-2 shadow-pop ${align === "end" ? "end-0" : "start-0"} ${side === "top" ? "bottom-full mb-3" : "top-full mt-3"}`}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
}

/** One row of a Menu. */
export function MenuItem({
  icon,
  children,
  onSelect,
  tone = "default",
  current = false,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onSelect: () => void;
  tone?: "default" | "danger";
  /** Where you already are. */
  current?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onSelect}
      aria-current={current ? "page" : undefined}
      className={`flex h-control items-center gap-4 rounded-md px-4 text-start text-body transition-colors hover:bg-subtle ${current ? "bg-muted font-medium" : ""} ${tone === "danger" ? "text-error" : "text-primary"}`}
    >
      {icon ? <span className="flex size-icon shrink-0 items-center justify-center text-secondary">{icon}</span> : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  );
}
