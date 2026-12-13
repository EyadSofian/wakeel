import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Monogram } from "./Frame";

/**
 * The column's brand row (Eyad, 2026-12-13): the mark and the name, and the way to fold the column.
 * There is no Collapse row at the bottom any more. Expanded, a quiet fold button sits at the row's
 * end and shows while the column is hovered or holds focus (always on touch screens). Collapsed,
 * the mark itself is the button: hovering or focusing it turns the mark into the expand icon, and
 * a click unfolds the column. Focus follows the toggle across the swap, so a keyboard user stays on it.
 */
export function FrameBrand({
  mark,
  name,
  collapsed,
  onToggle,
  labels,
  expandIcon,
  collapseIcon,
}: {
  /** The brand mark (an image the app supplies). */
  mark: ReactNode;
  name: ReactNode;
  collapsed: boolean;
  onToggle: () => void;
  labels: { expand: string; collapse: string };
  /** The app's own icons (each app has its icon set). */
  expandIcon: ReactNode;
  collapseIcon: ReactNode;
}) {
  const toggle = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the column folds or unfolds, to move focus to the toggle that replaced the one pressed
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    toggle.current?.focus();
  }, [collapsed]);
  const press = () => {
    refocus.current = toggle.current !== null && document.activeElement === toggle.current;
    onToggle();
  };
  if (collapsed) {
    return (
      <button
        ref={toggle}
        type="button"
        className="wk-frame-brand__unfold"
        onClick={press}
        aria-label={labels.expand}
        aria-expanded={false}
        title={labels.expand}
      >
        <span className="wk-frame-brand__mark" aria-hidden="true">
          {mark}
        </span>
        <span className="wk-frame-brand__swap" aria-hidden="true">
          {expandIcon}
        </span>
      </button>
    );
  }
  return (
    <>
      <span className="wk-frame-brand__mark" aria-hidden="true">
        {mark}
      </span>
      <span className="wk-frame-brand__name">{name}</span>
      <button
        ref={toggle}
        type="button"
        className="wk-frame-brand__fold"
        onClick={press}
        aria-label={labels.collapse}
        aria-expanded={true}
        title={labels.collapse}
      >
        {collapseIcon}
      </button>
    </>
  );
}

/** One row of the account menu: a link (`href`) or an action (`onSelect`). */
export interface AccountMenuEntry {
  key: string;
  label: string;
  icon: ReactNode;
  href?: string;
  onSelect?: () => void;
}

/** A two-way choice shown as a small segmented control inside the menu (theme, language). */
export interface AccountMenuChoice {
  key: string;
  label: string;
  options: readonly { value: string; label: ReactNode; title?: string; lang?: string }[];
  value: string;
  onChange: (value: string) => void;
}

/**
 * The person's menu at the foot of the column (Eyad, 2026-12-13: "the profile menu is weak").
 * The trigger is the person's card. The panel has a header with the avatar, name and email; then the
 * app's links (account security, and the Back Office for administrators); then the theme and the
 * language as two small choices; and sign out last, in the error colour.
 *
 * In the column (`placement="rail"`), expanded, it opens above the card at the column's width or
 * wider; collapsed, beside the column, so it is never clipped. In the top bar (`placement="bar"`,
 * ADR-098) the trigger is the person's round avatar and the panel drops below it, aligned to the
 * bar's end. It is a WAI-ARIA menu: the first entry takes focus on open;
 * the arrow keys, Home and End move between entries; Escape closes and returns to the trigger;
 * Tab closes. Nothing here fetches data.
 */
export function FrameAccountMenu({
  name,
  email,
  meta,
  collapsed = false,
  placement = "rail",
  label,
  entries,
  choices = [],
  signOut,
}: {
  name: string;
  email: string;
  /** Under the name on the card: the role, or the email when there is none. */
  meta?: string;
  collapsed?: boolean;
  /** Where the trigger lives: the column's foot, or the top bar (ADR-098). */
  placement?: "rail" | "bar";
  /** The accessible name of the trigger. */
  label: string;
  entries: readonly AccountMenuEntry[];
  choices?: readonly AccountMenuChoice[];
  signOut: { label: string; icon: ReactNode; onSelect: () => void };
}) {
  const [open, setOpen] = useState(false);
  const bar = placement === "bar";
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useLayoutEffect(() => {
    if (open) items(panel.current)[0]?.focus();
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = items(panel.current);
    const at = list.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") go(at + 1);
    else if (e.key === "ArrowUp") go(at - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(list.length - 1);
    else if (e.key === "Escape") close(true);
    else if (e.key === "Tab") {
      setOpen(false);
      return;
    } else return;
    e.preventDefault();
  };

  return (
    <div ref={root} className="wk-account">
      <button
        ref={trigger}
        type="button"
        className={bar ? "wk-utility wk-account__avatar" : "wk-frame-card wk-frame-card--quiet wk-account__trigger"}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title={bar ? label : collapsed ? name : undefined}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Monogram name={name || email} shape="round" />
        {collapsed || bar ? null : (
          <span className="wk-frame-card__text">
            <span className="wk-frame-card__title">
              <bdi dir="auto">{name || email}</bdi>
            </span>
            <span className="wk-frame-card__meta">{meta || email}</span>
          </span>
        )}
      </button>
      {open ? (
        <div
          ref={panel}
          id={id}
          role="menu"
          aria-label={label}
          tabIndex={-1}
          className="wk-account__panel wk-menu-enter"
          data-side={bar ? "below" : collapsed ? "beside" : "above"}
          onKeyDown={onKey}
        >
          <div className="wk-account__head">
            <Monogram name={name || email} shape="round" />
            <span className="wk-account__who">
              <bdi className="wk-account__name" dir="auto">
                {name || email}
              </bdi>
              {name ? (
                <span className="wk-account__email" dir="ltr">
                  {email}
                </span>
              ) : null}
            </span>
          </div>
          {entries.length > 0 ? (
            // biome-ignore lint/a11y/useSemanticElements: a group inside a menu, as WAI-ARIA defines it
            <div className="wk-account__section" role="group">
              {entries.map((entry) =>
                entry.href !== undefined ? (
                  <a
                    key={entry.key}
                    role="menuitem"
                    tabIndex={-1}
                    className="wk-account__item"
                    href={entry.href}
                    onClick={() => {
                      entry.onSelect?.();
                      setOpen(false);
                    }}
                  >
                    <span className="wk-account__icon" aria-hidden="true">
                      {entry.icon}
                    </span>
                    {entry.label}
                  </a>
                ) : (
                  <button
                    key={entry.key}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className="wk-account__item"
                    onClick={() => {
                      close(true);
                      entry.onSelect?.();
                    }}
                  >
                    <span className="wk-account__icon" aria-hidden="true">
                      {entry.icon}
                    </span>
                    {entry.label}
                  </button>
                ),
              )}
            </div>
          ) : null}
          {choices.length > 0 ? (
            <div className="wk-account__section">
              {choices.map((choice) => (
                // biome-ignore lint/a11y/useSemanticElements: a radio group inside a menu, as WAI-ARIA defines it
                <div key={choice.key} className="wk-account__choice" role="group" aria-label={choice.label}>
                  <span className="wk-account__choice-label" aria-hidden="true">
                    {choice.label}
                  </span>
                  <span className="wk-account__segments">
                    {choice.options.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        role="menuitemradio"
                        tabIndex={-1}
                        aria-checked={choice.value === option.value}
                        title={option.title}
                        lang={option.lang}
                        className="wk-account__segment"
                        onClick={() => choice.onChange(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="wk-account__section">
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="wk-account__item wk-account__item--danger"
              onClick={() => {
                setOpen(false);
                signOut.onSelect();
              }}
            >
              <span className="wk-account__icon" aria-hidden="true">
                {signOut.icon}
              </span>
              {signOut.label}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function items(panel: HTMLElement | null): HTMLElement[] {
  if (!panel) return [];
  return Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"]'));
}
