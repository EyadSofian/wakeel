import type { ReactNode } from "react";
import { useFrameUtilities } from "./Utilities";

/**
 * The page header inside the content (ADR-092 §2): where you are, the page's title or a greeting,
 * one line of context, and the page's own actions on the end side. It is not a bar: it sits on the
 * canvas with the page, so a dashboard reads as one surface.
 *
 * ADR-101: its first line is the page's top bar. The breadcrumb sits on the start side and the
 * frame's own controls (theme, language, the person's menu) on the end side, so they are in the
 * same corner on every page; the title and the page's actions follow on the next line.
 */
export function DashboardHeader({
  crumbs,
  title,
  description,
  actions,
  crumbsLabel = "Breadcrumb",
}: {
  /** Parent pages, each a link the app renders; the current page is the title. */
  crumbs?: ReactNode[];
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** The breadcrumb's accessible name, in the app's language. */
  crumbsLabel?: string;
}) {
  const utilities = useFrameUtilities();
  const hasCrumbs = crumbs !== undefined && crumbs.length > 0;
  return (
    <header className="wk-dash-header">
      {hasCrumbs || utilities ? (
        <div className="wk-dash-header__top">
          {hasCrumbs ? (
            <nav aria-label={crumbsLabel}>
              <ol className="wk-crumbs">
                {crumbs.map((crumb, i) => (
                  // Crumbs are a fixed path, never reordered: the position is the identity.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above
                  <li key={i}>{crumb}</li>
                ))}
              </ol>
            </nav>
          ) : null}
          {utilities}
        </div>
      ) : null}
      <div className="wk-dash-header__lead">
        <h1 className="wk-dash-header__title" dir="auto">
          {title}
        </h1>
        {description ? (
          <p className="wk-dash-header__description" dir="auto">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="wk-dash-header__actions">{actions}</div> : null}
    </header>
  );
}

/**
 * Today's date as a chip, from the person's own clock in the page's locale. The reference's weather
 * and clock have nothing behind them in Wakeelk, so only the date is shown.
 */
export function DateChip({ date, locale = "en" }: { date: Date; locale?: string }) {
  const label = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short" }).format(date);
  return (
    <time className="wk-date-chip" dateTime={date.toISOString().slice(0, 10)}>
      {label}
    </time>
  );
}

/**
 * A group of at most three header actions in one pill (the reference's "Home · Add tasks"). Items
 * are the app's own links or buttons with `SEGMENT_ITEM`; mark the page you are on with
 * aria-current="page".
 */
export function SegmentedActions({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of links and buttons, not a form fieldset
    <div className="wk-segments" role="group" aria-label={label}>
      {children}
    </div>
  );
}
export const SEGMENT_ITEM = "wk-segments__item";

/** A search field shaped as a pill, for the page it is on. */
export function HeaderSearch({
  label,
  value,
  onChange,
  placeholder,
  icon,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  icon: ReactNode;
}) {
  return (
    <label className="wk-header-search">
      <span className="wk-header-search__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder ?? label}
        dir="auto"
        className="wk-header-search__input"
      />
    </label>
  );
}

/** The page's content column: full width up to the wide page, on the 4 px grid. */
export function DashboardPage({ children }: { children: ReactNode }) {
  // The page rises with its screen (`wk-screen-enter`); a second fade here would flash the canvas.
  return <div className="wk-dash-page">{children}</div>;
}
