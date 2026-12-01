import { ArrowRight, Pause, Play } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useStrings } from "../../content/localized";
import { type ProductShotId, shot } from "../../content/product-shots";
import { localePath, useLocale } from "../../i18n";
import { tour } from "../../motion";
import "./product-tabs.css";

const SHOTS: Record<string, { shot: ProductShotId; href: string }> = {
  build: { shot: "canvas", href: "/platform/studio/" },
  connect: { shot: "deliveries", href: "/platform/bridge-api/" },
  test: { shot: "rtl", href: "/platform/evaluations/" },
  deploy: { shot: "versions", href: "/platform/studio/" },
  observe: { shot: "trace", href: "/platform/traces/" },
};

/**
 * Product overview: a guided tour over real Studio screenshots. Tabs follow the WAI-ARIA pattern
 * (arrow keys, Home, End). The tour advances on its own while it is on screen; it pauses on hover or
 * focus, stops for good once the visitor picks a tab, has a pause button, and never runs with
 * reduced motion.
 */
export function ProductTabs() {
  const s = useStrings();
  const l = useLocale();
  const tabsData = s.overview.tabs;
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [held, setHeld] = useState(false);
  const playing = visible && !stopped;
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();

  // Start the tour only when the section is on screen and motion is welcome.
  useEffect(() => {
    const el = root.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver(([e]) => setVisible(e?.isIntersecting ?? false), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Hold the tour while the pointer or focus is inside it.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const hold = () => setHeld(true);
    const release = () => setHeld(false);
    const blur = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node | null)) setHeld(false);
    };
    el.addEventListener("pointerenter", hold);
    el.addEventListener("pointerleave", release);
    el.addEventListener("focusin", hold);
    el.addEventListener("focusout", blur);
    return () => {
      el.removeEventListener("pointerenter", hold);
      el.removeEventListener("pointerleave", release);
      el.removeEventListener("focusin", hold);
      el.removeEventListener("focusout", blur);
    };
  }, []);

  useEffect(() => {
    if (!playing || held) return;
    const t = window.setTimeout(() => setActive((a) => (a + 1) % tabsData.length), tour.interval * 1000);
    return () => window.clearTimeout(t);
  }, [playing, held, tabsData.length]);

  const choose = (i: number) => {
    setActive(i);
    setStopped(true);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = tabsData.length - 1;
    const forward = l === "ar" ? "ArrowLeft" : "ArrowRight";
    const back = l === "ar" ? "ArrowRight" : "ArrowLeft";
    const map: Record<string, number> = {
      [forward]: active === last ? 0 : active + 1,
      [back]: active === 0 ? last : active - 1,
      Home: 0,
      End: last,
    };
    const next = map[e.key];
    if (next === undefined) return;
    e.preventDefault();
    choose(next);
    tabs.current[next]?.focus();
  };

  const timing = { "--mk-tour": `${tour.interval}s` } as CSSProperties;

  return (
    <div ref={root} className="mk-po" data-playing={playing && !held ? "" : undefined} style={timing}>
      <div className="mk-po__bar-row">
        <div className="mk-po__list" role="tablist" aria-label={s.overview.tablist} onKeyDown={onKey}>
          {tabsData.map((t, i) => (
            <button
              key={t.id}
              ref={(n) => {
                tabs.current[i] = n;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${t.id}`}
              aria-selected={i === active}
              aria-controls={`${base}-panel-${t.id}`}
              tabIndex={i === active ? 0 : -1}
              className="mk-po__tab"
              onClick={() => choose(i)}
            >
              {t.label}
              {i === active ? (
                <span key={`${active}-${playing}`} className="mk-po__progress" aria-hidden="true" />
              ) : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="mk-po__play"
          aria-label={playing ? s.overview.pause : s.overview.play}
          onClick={() => setStopped((x) => !x)}
          hidden={!visible && !stopped}
        >
          {playing ? (
            <Pause size={16} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Play size={16} strokeWidth={1.75} aria-hidden="true" />
          )}
        </button>
      </div>
      {tabsData.map((t, i) => {
        const meta = SHOTS[t.id];
        const sh = shot(meta?.shot);
        return (
          <div
            key={t.id}
            role="tabpanel"
            id={`${base}-panel-${t.id}`}
            aria-labelledby={`${base}-tab-${t.id}`}
            hidden={i !== active}
            className="mk-po__panel"
          >
            {sh ? (
              <figure className="mk-po__frame">
                <div className="mk-po__chrome" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </div>
                <img
                  src={sh.file}
                  alt={sh.alt}
                  width={sh.width}
                  height={sh.height}
                  loading={i === 0 ? "eager" : "lazy"}
                  decoding="async"
                />
              </figure>
            ) : null}
            <div className="mk-po__card">
              <h3 className="mk-po__title">{t.title}</h3>
              <p className="mk-po__body">{t.body}</p>
              <ul className="mk-po__points">
                {t.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <a className="mk-po__link" href={localePath(l, meta?.href ?? "/platform/")}>
                {s.overview.explore(t.label)}
                <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />
              </a>
            </div>
          </div>
        );
      })}
      <p className="mk-po__note">{s.overview.note}</p>
    </div>
  );
}
