import { type CSSProperties, type KeyboardEvent, type ReactNode, useRef } from "react";
import { formatStat, type ProgressTone, progressOf } from "./model";

/**
 * The dashboard widgets (ADR-092 §3). Every one takes real data and a `loading` flag, and none
 * renders a number it was not given. Colour stays Wakeelk's: the turquoise accent, the ink tile,
 * neutrals, and status colours only where there is a status.
 */

/**
 * ADR-096: `highlight` is the orange tile, for the one figure a page wants to set apart.
 * ADR-118: `info` is the blue tile, for people and records. A row of stat cards reads ink, info,
 * highlight, accent.
 */
export type WidgetTone = "accent" | "ink" | "neutral" | "highlight" | "info";

/** A small coloured square holding an icon: stat cards, card headers and a table's type column. */
export function TypeTile({
  icon,
  tone = "accent",
  size = "md",
}: {
  icon: ReactNode;
  tone?: WidgetTone;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className={`wk-type-tile wk-type-tile--${tone} wk-type-tile--${size}`} aria-hidden="true">
      {icon}
    </span>
  );
}

/** The base surface: a hairline card with the widget radius. Lifts only when it is a link. */
export function Card({
  title,
  icon,
  actions,
  children,
  flush = false,
  className,
  label,
  busy,
}: {
  title?: ReactNode;
  /** An icon for the header; drawn on an ink tile like the reference's card headers. */
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  /** No padding under the header: a table or a list that runs to the card's edges. */
  flush?: boolean;
  className?: string;
  /** Accessible name when the card has no visible title. */
  label?: string;
  busy?: boolean;
}) {
  return (
    <section
      className={["wk-card", flush ? "wk-card--flush" : "", className].filter(Boolean).join(" ")}
      aria-label={label}
      aria-busy={busy}
    >
      {title || actions ? (
        <header className="wk-card__header">
          {icon ? <TypeTile icon={icon} tone="ink" size="sm" /> : null}
          {title ? <h2 className="wk-card__title">{title}</h2> : null}
          {actions ? <div className="wk-card__actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className="wk-card__body">{children}</div>
    </section>
  );
}

export interface Trend {
  /** "+30% from last week", "Same as last week". */
  label: string;
  /** Whether the change is good news; null when there is nothing to judge (no comparison). */
  good: boolean | null;
}

/**
 * A big number with its caption (the reference's "44 hours / at work last week"): an icon tile, the
 * value at the stat size, the caption, and the change. One soft shape in the end-top corner is the
 * only decoration a card carries (ADR-092 §3).
 */
export function StatCard({
  icon,
  value,
  caption,
  trend,
  tone = "accent",
  loading = false,
  locale = "en",
}: {
  icon: ReactNode;
  value: number | string;
  caption: string;
  trend?: Trend;
  tone?: WidgetTone;
  loading?: boolean;
  locale?: string;
}) {
  return (
    <article className={`wk-stat wk-stat--${tone}`} aria-busy={loading}>
      <svg className="wk-stat__shape" viewBox="0 0 96 96" aria-hidden="true" focusable="false">
        <path d="M96 0V78C78 82 66 70 60 54C53 36 40 30 24 26C12 23 6 12 6 0Z" />
      </svg>
      <TypeTile icon={icon} tone={tone} size="lg" />
      {loading ? (
        <span className="wk-stat__skeleton" aria-hidden="true">
          <span className="wk-skeleton wk-skeleton--stat" />
          <span className="wk-skeleton wk-skeleton--line" />
        </span>
      ) : (
        <span className="wk-stat__text">
          <span className="wk-stat__value">{typeof value === "number" ? formatStat(value, locale) : value}</span>
          <span className="wk-stat__caption" dir="auto">
            {caption}
          </span>
        </span>
      )}
      {trend && !loading ? (
        <span className="wk-stat__trend" data-good={trend.good === null ? undefined : String(trend.good)} dir="auto">
          {trend.label}
        </span>
      ) : null}
    </article>
  );
}

/** Class for the dashed placeholder that starts something (a link or a button the app renders). */
export const ADD_CARD = "wk-add-card";

/** The inside of an add card: the round plus, what it adds, and one line on it. */
export function AddCardBody({ title, detail, icon }: { title: string; detail?: string; icon: ReactNode }) {
  return (
    <>
      <span className="wk-add-card__plus" aria-hidden="true">
        {icon}
      </span>
      <span className="wk-add-card__title" dir="auto">
        {title}
      </span>
      {detail ? (
        <span className="wk-add-card__detail" dir="auto">
          {detail}
        </span>
      ) : null}
    </>
  );
}

/**
 * The one highlighted card on a page: a solid accent surface with dark ink (the reference's
 * "Go premium"). In Wakeelk it carries the workspace's plan and what it includes.
 */
export function FeatureCard({
  title,
  detail,
  chips,
  action,
  loading = false,
}: {
  title: string;
  detail?: string;
  chips?: string[];
  /** A link or button in the end-top corner, the app's own. */
  action?: ReactNode;
  loading?: boolean;
}) {
  return (
    <article className="wk-feature" aria-busy={loading}>
      <svg className="wk-feature__shape" viewBox="0 0 160 120" aria-hidden="true" focusable="false">
        <path d="M0 96C28 78 52 92 80 74C108 56 120 24 160 18" />
        <path d="M0 116C34 98 60 110 90 92C118 74 132 46 160 40" />
      </svg>
      <div className="wk-feature__head">
        {loading ? (
          <span className="wk-skeleton wk-skeleton--feature" aria-hidden="true" />
        ) : (
          <span className="wk-feature__title" dir="auto">
            {title}
          </span>
        )}
        {action}
      </div>
      {detail && !loading ? (
        <span className="wk-feature__detail" dir="auto">
          {detail}
        </span>
      ) : null}
      {chips && chips.length > 0 && !loading ? (
        <ul className="wk-feature__chips">
          {chips.map((chip) => (
            <li key={chip} className="wk-feature__chip" dir="auto">
              {chip}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/**
 * One labelled bar for a quota: what is used against the limit. `limit: null` is no cap and draws
 * no bar. The bar warns at 80 % and is an error at the limit (ADR-092 §3).
 */
export function ProgressRow({
  label,
  used,
  limit,
  format = (n) => formatStat(n),
  describe = (u, l) => (l === null ? `${u} · No limit` : `${u} of ${l}`),
  status = true,
}: {
  label: string;
  used: number;
  limit: number | null;
  format?: (n: number) => string;
  /** The value as words, for the locale: "3 of 25", "٣ من ٢٥", "12 · No limit". */
  describe?: (used: string, limit: string | null) => string;
  /** A quota warns at 80 % and fails at 100 %; a share of a whole (plans, sources) has no status. */
  status?: boolean;
}) {
  const p = progressOf(used, limit);
  const text = describe(format(used), limit === null ? null : format(limit));
  return (
    <div className="wk-progress">
      <div className="wk-progress__line">
        <span className="wk-progress__label" dir="auto">
          {label}
        </span>
        <span className="wk-progress__value" dir="auto">
          {text}
        </span>
      </div>
      {p.ratio === null ? null : (
        // biome-ignore lint/a11y/useSemanticElements: <meter> cannot be styled to the token bar in every engine
        <span
          className="wk-progress__track"
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit ?? 0}
          aria-valuenow={Math.min(used, limit ?? used)}
          aria-valuetext={text}
          data-tone={!status || p.tone === "normal" ? undefined : (p.tone satisfies ProgressTone)}
          data-share={status ? undefined : "true"}
        >
          <span className="wk-progress__fill" style={{ "--wk-ratio": p.ratio } as CSSProperties} />
        </span>
      )}
    </div>
  );
}

export interface SwitcherOption<V extends string> {
  value: V;
  label: string;
}

/**
 * The floating view switcher at the bottom of a page (the reference's "Dashboard 1 / Dashboard 2"):
 * two or three views of one thing. Radio-group semantics; the arrow keys move and select.
 */
export function FloatingSwitcher<V extends string>({
  label,
  title,
  options,
  value,
  onChange,
}: {
  label: string;
  /** A short visible lead-in ("View"), muted. */
  title?: string;
  options: readonly SwitcherOption<V>[];
  value: V;
  onChange: (value: V) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    const step =
      event.key === forward || event.key === "ArrowDown" ? 1 : event.key === back || event.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    onChange(option.value);
    refs.current[next]?.focus();
  };
  return (
    <div className="wk-switcher-dock">
      <div className="wk-switcher" role="radiogroup" aria-label={label} onKeyDown={move}>
        {title ? (
          <span className="wk-switcher__title" aria-hidden="true">
            {title}
          </span>
        ) : null}
        {options.map((o, i) => (
          // biome-ignore lint/a11y/useSemanticElements: a pill of buttons in a radio group, not form inputs
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={o.value === value}
            tabIndex={o.value === value ? 0 : -1}
            className="wk-switcher__option"
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A grid of widgets: stat cards in a row, then wider cards; collapses on narrow screens. */
export function WidgetGrid({ children, variant = "stats" }: { children: ReactNode; variant?: "stats" | "split" }) {
  return <div className={`wk-widgets wk-widgets--${variant}`}>{children}</div>;
}
