import { type CSSProperties, type KeyboardEvent, useId, useRef, useState } from "react";
import { chartGeometry, formatStat } from "./model";

/**
 * A daily line chart (ADR-092 §3): the series as a smooth turquoise line with a light fill, a dark
 * pill with each day's value on the line (the reference's "8h" markers), the days along the bottom,
 * and a floating card with the day's numbers on hover or focus. A second series is allowed only
 * for a status (errors), and shows in that card, not as a second line.
 *
 * Each day is a focusable column; arrow keys move between days in reading order, so RTL reads the
 * days from the right, and the SVG is mirrored to match.
 */
export interface ChartDay {
  /** Short label under the column: "Mon", "١٢ ديسمبر". */
  label: string;
  /** Long label for the card and the accessible name: "Monday 7 December". */
  title: string;
  value: number;
  /** A status series (errors), shown in the card only. */
  status?: number;
  /** A second series drawn as an orange line on the same scale (ADR-096), with no pills. */
  second?: number;
}

export function LineChart({
  days,
  label,
  valueName,
  statusName,
  secondName,
  locale = "en",
}: {
  days: readonly ChartDay[];
  /** What the chart shows, for screen readers: "Messages per day, last 7 days". */
  label: string;
  /** The series' name in the card: "Messages". */
  valueName: string;
  statusName?: string;
  /** The second series' name ("New workspaces"); the line is drawn when the days carry `second`. */
  secondName?: string;
  locale?: string;
}) {
  const hasSecond = secondName !== undefined && days.some((d) => d.second !== undefined);
  const scale = hasSecond ? Math.max(...days.map((d) => Math.max(d.value, d.second ?? 0))) : undefined;
  const geometry = chartGeometry(
    days.map((d) => d.value),
    scale === undefined ? {} : { scale },
  );
  const second = hasSecond
    ? chartGeometry(
        days.map((d) => d.second ?? 0),
        { scale },
      )
    : null;
  const [active, setActive] = useState<number | null>(null);
  const [focus, setFocus] = useState(Math.max(0, days.length - 1));
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const shown = active === null ? null : days[active];
  const point = active === null ? undefined : geometry.points[active];

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const next = rtl ? "ArrowLeft" : "ArrowRight";
    const prev = rtl ? "ArrowRight" : "ArrowLeft";
    let to = focus;
    if (event.key === next) to = Math.min(days.length - 1, focus + 1);
    else if (event.key === prev) to = Math.max(0, focus - 1);
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = days.length - 1;
    else if (event.key === "Escape") return setActive(null);
    else return;
    event.preventDefault();
    setFocus(to);
    setActive(to);
    refs.current[to]?.focus();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled group of day buttons, not a form fieldset
    <div className="wk-chart" role="group" aria-label={label} onKeyDown={move} onMouseLeave={() => setActive(null)}>
      {hasSecond ? (
        <div className="wk-chart__legend" aria-hidden="true">
          <span className="wk-chart__legend-item">
            <span className="wk-chart__tip-key wk-chart__tip-key--value" />
            <span dir="auto">{valueName}</span>
          </span>
          <span className="wk-chart__legend-item">
            <span className="wk-chart__tip-key wk-chart__tip-key--second" />
            <span dir="auto">{secondName}</span>
          </span>
        </div>
      ) : null}
      <svg className="wk-chart__plot" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <line className="wk-chart__base" x1="0" x2="100" y1="100" y2="100" vectorEffect="non-scaling-stroke" />
        <path className="wk-chart__area" d={geometry.area} />
        <path className="wk-chart__line" d={geometry.line} vectorEffect="non-scaling-stroke" />
        {second ? (
          <path className="wk-chart__line wk-chart__line--second" d={second.line} vectorEffect="non-scaling-stroke" />
        ) : null}
      </svg>
      {geometry.points.map((p, i) => {
        const day = days[i] as ChartDay;
        const name = `${day.title}: ${formatStat(day.value, locale)} ${valueName.toLowerCase()}${
          hasSecond && day.second !== undefined
            ? `, ${formatStat(day.second, locale)} ${secondName?.toLowerCase()}`
            : ""
        }${
          statusName && day.status !== undefined
            ? `, ${formatStat(day.status, locale)} ${statusName.toLowerCase()}`
            : ""
        }`;
        return (
          <button
            key={day.title}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            className="wk-chart__day"
            style={{ "--wk-x": p.x, "--wk-y": p.y } as CSSProperties}
            aria-label={name}
            aria-describedby={active === i ? id : undefined}
            tabIndex={i === focus ? 0 : -1}
            data-active={active === i ? "true" : undefined}
            onMouseEnter={() => setActive(i)}
            onFocus={() => {
              setFocus(i);
              setActive(i);
            }}
            onBlur={() => setActive(null)}
          >
            <span className="wk-chart__pill">{formatStat(day.value, locale)}</span>
            <span className="wk-chart__dot" />
            <span className="wk-chart__label" dir="auto">
              {day.label}
            </span>
          </button>
        );
      })}
      {shown && point ? (
        <div
          id={id}
          role="tooltip"
          className="wk-chart__tip"
          data-side={point.x > 60 ? "start" : "end"}
          style={{ "--wk-x": point.x, "--wk-y": point.y } as CSSProperties}
        >
          <span className="wk-chart__tip-title" dir="auto">
            {shown.title}
          </span>
          <span className="wk-chart__tip-row">
            <span className="wk-chart__tip-key wk-chart__tip-key--value" aria-hidden="true" />
            <span dir="auto">{valueName}</span>
            <strong>{formatStat(shown.value, locale)}</strong>
          </span>
          {hasSecond && shown.second !== undefined ? (
            <span className="wk-chart__tip-row">
              <span className="wk-chart__tip-key wk-chart__tip-key--second" aria-hidden="true" />
              <span dir="auto">{secondName}</span>
              <strong>{formatStat(shown.second, locale)}</strong>
            </span>
          ) : null}
          {statusName && shown.status !== undefined ? (
            <span className="wk-chart__tip-row">
              <span className="wk-chart__tip-key wk-chart__tip-key--status" aria-hidden="true" />
              <span dir="auto">{statusName}</span>
              <strong>{formatStat(shown.status, locale)}</strong>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
