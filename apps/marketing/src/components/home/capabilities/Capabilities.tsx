import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  CornerUpLeft,
  Database,
  FileText,
  Globe,
  Sheet,
  UserRound,
} from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { type CapabilityId, homeScenes } from "../../../content/home-scenes";
import { dirOf, localePath, useLocale } from "../../../i18n";
import "./capabilities.css";

const FILE_ICONS = [FileText, Sheet, Globe] as const;
const TOOL_ICONS = [Database, Sheet, CalendarClock] as const;

/** Each card's picture: a small, real-looking piece of the product, built from markup. */
function Visual({ id }: { id: CapabilityId }) {
  const d = homeScenes[useLocale()].capabilities.demo;
  switch (id) {
    case "files":
      return (
        <ul className="cp-rows">
          {d.files.map((f, i) => {
            const Icon = FILE_ICONS[i] ?? FileText;
            const busy = i === d.files.length - 1;
            return (
              <li key={f.name} className="cp-row" data-busy={busy || undefined}>
                <Icon size={18} aria-hidden="true" />
                <span dir="auto">{f.name}</span>
                <span className="cp-tag">{f.state}</span>
              </li>
            );
          })}
        </ul>
      );
    case "architect":
      return (
        <div className="cp-team">
          <span className="cp-team__lead">{d.team.lead}</span>
          <svg viewBox="0 0 300 60" className="cp-team__lines" aria-hidden="true" preserveAspectRatio="none">
            <path d="M150 0 V30 M50 60 V42 Q50 30 62 30 H238 Q250 30 250 42 V60 M150 30 V60" pathLength={1} />
          </svg>
          <span className="cp-team__row">
            {d.team.members.map((m, i) => (
              <span key={m} style={{ "--i": i } as CSSProperties}>
                {m}
              </span>
            ))}
          </span>
        </div>
      );
    case "tools":
      return (
        <ul className="cp-rows">
          {d.tools.map((t, i) => {
            const Icon = TOOL_ICONS[i] ?? Database;
            return (
              <li key={t} className="cp-row">
                <Icon size={18} aria-hidden="true" />
                <span>{t}</span>
                <span className="cp-switch" data-on="" />
              </li>
            );
          })}
        </ul>
      );
    case "runs":
      return (
        <ul className="cp-runs">
          {d.runs.map((r, i) => (
            <li key={r.name} style={{ "--share": r.share, "--i": i } as CSSProperties}>
              <span>{r.name}</span>
              <span className="cp-runs__time">{r.time}</span>
              <i />
            </li>
          ))}
        </ul>
      );
    case "handoff":
      return (
        <div className="cp-note">
          <p className="cp-note__reason">{d.handoff.reason}</p>
          <p>{d.handoff.summary}</p>
          <p className="cp-note__to">
            <UserRound size={18} aria-hidden="true" />
            {d.handoff.to}
          </p>
        </div>
      );
    case "followup":
      return (
        <div className="cp-quiet">
          <p>{d.followup.quiet}</p>
          <span className="cp-tag">
            <Clock size={16} aria-hidden="true" />
            {d.followup.wait}
          </span>
          <p className="cp-quiet__message">{d.followup.message}</p>
        </div>
      );
    case "versions":
      return (
        <ul className="cp-rows">
          {d.versions.map((v) => (
            <li key={v.name} className="cp-row" data-live={v.live || undefined}>
              {v.live ? <Check size={18} aria-hidden="true" /> : <CornerUpLeft size={18} aria-hidden="true" />}
              <span>{v.name}</span>
              <span className="cp-tag">{v.state}</span>
            </li>
          ))}
        </ul>
      );
  }
}

/** What the platform does, as a row of cards the visitor can swipe, scroll or step through. */
export function Capabilities() {
  const l = useLocale();
  const c = homeScenes[l].capabilities;
  const list = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState({ start: true, end: false, share: 0 });

  const read = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const travel = el.scrollWidth - el.clientWidth;
    // In a right-to-left page scrollLeft runs from 0 down to a negative number.
    const x = Math.abs(el.scrollLeft);
    setAt({ start: x < 4, end: x > travel - 4, share: travel > 0 ? x / travel : 1 });
  }, []);
  useEffect(() => {
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [read]);

  const step = (direction: 1 | -1) => {
    const el = list.current;
    const card = el?.querySelector("li");
    if (!el || !card) return;
    const width = card.getBoundingClientRect().width + Number.parseFloat(getComputedStyle(el).columnGap || "0");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({
      left: width * direction * (dirOf(l) === "rtl" ? -1 : 1),
      behavior: still ? "instant" : "smooth",
    });
  };

  return (
    <section className="mk-section cp" aria-labelledby="capabilities-title">
      <div className="mk-container cp__head">
        <div>
          <h2 id="capabilities-title" className="mk-display-1">
            {c.title}
          </h2>
          <p className="mk-lead mk-muted">{c.lead}</p>
        </div>
        <div className="cp__arrows">
          <button type="button" onClick={() => step(-1)} disabled={at.start} aria-label={c.previous}>
            <ArrowLeft size={20} aria-hidden="true" className="mk-flip-rtl" />
          </button>
          <button type="button" onClick={() => step(1)} disabled={at.end} aria-label={c.next}>
            <ArrowRight size={20} aria-hidden="true" className="mk-flip-rtl" />
          </button>
        </div>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must be reachable by keyboard. */}
      <ul ref={list} className="cp__list" onScroll={read} tabIndex={0} aria-label={c.list}>
        {c.cards.map((card, i) => (
          <li key={card.id} className="cp__card" data-tone={i % 4}>
            <a href={localePath(l, card.href)}>
              <div className="cp__visual" aria-hidden="true">
                <Visual id={card.id} />
              </div>
              <h3 className="mk-display-3">{card.title}</h3>
              <p>{card.body}</p>
            </a>
          </li>
        ))}
      </ul>
      <div className="mk-container" data-reveal-skip="">
        <div className="cp__progress" aria-hidden="true">
          <i style={{ "--share": at.share } as CSSProperties} />
        </div>
      </div>
    </section>
  );
}
