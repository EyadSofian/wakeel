import { ArrowLeft, ArrowRight, Check, Clock } from "lucide-react";
import { animate } from "motion";
import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import type { Billing } from "../../content/commercial";
import { useStrings } from "../../content/localized";
import { addOns, bookText, type CatalogPlan, catalog, planName, tx } from "../../content/plans";
import { formatUsd, priceView } from "../../content/pricing";
import { localePath, useLocale } from "../../i18n";
import { book as B, indicator, instant } from "../../motion";
import { Button } from "../Button";
import "./pricing.css";

/*
 * The price book (owner, 2026-12-11: "a pricing book I can sit and leaf through"). Seven pages on
 * four leaves, like a printed booklet:
 *
 *   leaf 0: front cover        | back: how pricing works
 *   leaf 1: Starter            | back: Business
 *   leaf 2: Agency             | back: add-ons and Enterprise
 *   leaf 3: "ready to build?"  | back: back cover
 *
 * Turning a leaf rotates it over the spine. Closed, the book sits centred on its cover; open, the
 * spread is centred. Arabic opens from the right. Hidden pages are `inert`. On a phone the pages
 * are a swipeable strip of single pages instead.
 */

const LEAVES = 4;
type Face = "cover" | "how" | "starter" | "business" | "agency" | "extras" | "back" | "backcover";
const FACES: readonly [Face, Face][] = [
  ["cover", "how"],
  ["starter", "business"],
  ["agency", "extras"],
  ["back", "backcover"],
];
/** Reading order of the real pages, for the phone strip and the page counter. */
const ORDER: readonly Face[] = ["cover", "how", "starter", "business", "agency", "extras", "back"];

function usePlan(id: CatalogPlan["id"]) {
  return catalog.find((p) => p.id === id) as CatalogPlan;
}

function Price({ plan, billing }: { plan: CatalogPlan; billing: Billing }) {
  const t = useStrings().pricing;
  const v = priceView(plan.price, billing);
  return (
    <div className="mk-price">
      <p className="mk-price__value" dir="ltr">
        {formatUsd(v.perMonth)}
        <span className="mk-price__unit">{t.perMonth}</span>
      </p>
      <p className="mk-price__label">
        {v.chargedYearly !== null && v.savingYearly !== null
          ? t.chargedYearly(formatUsd(v.chargedYearly), formatUsd(v.savingYearly), v.discountPercent)
          : t.billedMonthly}
      </p>
    </div>
  );
}

function PlanPage({ id, billing }: { id: CatalogPlan["id"]; billing: Billing }) {
  const plan = usePlan(id);
  const l = useLocale();
  const t = useStrings().pricing;
  const n = (v: number) => new Intl.NumberFormat(l === "ar" ? "ar-EG" : "en-US").format(v);
  return (
    <article className="mk-page__inner mk-plan-page" data-plan={plan.id}>
      <header className="mk-plan-page__head">
        <div className="mk-plan-page__name">
          <h3 className="mk-display-3">{tx(l, plan.name)}</h3>
          {plan.featured ? <span className="mk-tier__flag">{t.forAgencies}</span> : null}
        </div>
        {plan.headline ? <p className="mk-tier__headline">{tx(l, plan.headline)}</p> : null}
        <p className="mk-muted mk-small">{tx(l, plan.audience)}</p>
      </header>
      <Price plan={plan} billing={billing} />
      <Button
        href={localePath(l, `/contact/?topic=${plan.cta.topic}`)}
        variant={plan.featured ? "primary" : "secondary"}
        className="mk-plan-page__cta"
      >
        {tx(l, plan.cta.label)}
      </Button>
      <dl className="mk-plan-page__allowances" data-many={plan.allowances.length > 6 ? "" : undefined}>
        {plan.allowances.map((a) => (
          <div key={a.label.en}>
            <dd>{a.value === null ? t.noAgentLimit : `${n(a.value)}${a.unit ? ` ${tx(l, a.unit)}` : ""}`}</dd>
            <dt>{tx(l, a.label)}</dt>
          </div>
        ))}
      </dl>
      <div className="mk-plan-page__body">
        <p className="mk-tier__subhead">
          {plan.inherits ? t.everythingIn(tx(l, planName(plan.inherits))) : t.includes}
        </p>
        <ul className="mk-tier__features">
          {plan.features.map((f) => (
            <li key={f.text.en} data-status={f.status}>
              {f.status === "available" ? (
                <Check size={15} strokeWidth={2} aria-hidden="true" className="mk-tier__tick" />
              ) : (
                <Clock size={15} strokeWidth={1.75} aria-hidden="true" className="mk-tier__soon" />
              )}
              <span>
                {tx(l, f.text)}
                {f.status === "planned" ? <span className="mk-tier__planned">{t.planned}</span> : null}
              </span>
            </li>
          ))}
          <li data-status="available">
            <Check size={15} strokeWidth={2} aria-hidden="true" className="mk-tier__tick" />
            <span>{tx(l, plan.support)}</span>
          </li>
        </ul>
      </div>
    </article>
  );
}

function PageContent({ face, billing, folio }: { face: Face; billing: Billing; folio: number }) {
  const l = useLocale();
  let body: ReactNode = null;
  if (face === "cover")
    body = (
      <div className="mk-page__inner mk-cover">
        <img src="/brand/wakeelk-mark.png" alt="" width={56} height={56} className="mk-cover__mark" />
        <p className="mk-cover__kicker">{tx(l, bookText.coverKicker)}</p>
        <h3 className="mk-cover__title">{tx(l, bookText.coverTitle)}</h3>
        <ul className="mk-cover__plans">
          {catalog.map((p) => (
            <li key={p.id}>
              <span>{tx(l, p.name)}</span>
              <span dir="ltr">{formatUsd(priceView(p.price, billing).perMonth)}</span>
            </li>
          ))}
        </ul>
        <p className="mk-cover__hint">
          {tx(l, bookText.coverHint)}
          <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />
        </p>
      </div>
    );
  else if (face === "how")
    body = (
      <div className="mk-page__inner mk-how">
        <h3 className="mk-display-3">{tx(l, bookText.howTitle)}</h3>
        <ol className="mk-how__list">
          {bookText.howPoints[l].map((p, i) => (
            <li key={p}>
              <span className="mk-how__num">{i + 1}</span>
              <span>{p}</span>
            </li>
          ))}
        </ol>
      </div>
    );
  else if (face === "starter" || face === "business" || face === "agency")
    body = <PlanPage id={face} billing={billing} />;
  else if (face === "extras")
    body = (
      <div className="mk-page__inner mk-extras">
        <h3 className="mk-display-3">{tx(l, bookText.extrasTitle)}</h3>
        <ul className="mk-extras__list">
          {addOns.map((a) => (
            <li key={a.name.en}>
              <span>{tx(l, a.name)}</span>
              <span className="mk-extras__price">
                <span dir="ltr">{formatUsd(a.price)}</span> {tx(l, a.per)}
              </span>
            </li>
          ))}
        </ul>
        <div className="mk-extras__enterprise">
          <h4 className="mk-title">{tx(l, bookText.enterpriseTitle)}</h4>
          <p className="mk-muted mk-small">{tx(l, bookText.enterpriseBody)}</p>
          <Button href={localePath(l, "/contact/?topic=enterprise")} variant="secondary">
            {tx(l, bookText.enterpriseCta)}
          </Button>
        </div>
      </div>
    );
  else if (face === "back")
    body = (
      <div className="mk-page__inner mk-cover mk-cover--back">
        <img src="/brand/wakeelk-mark.png" alt="" width={44} height={44} className="mk-cover__mark" />
        <h3 className="mk-cover__title">{tx(l, bookText.backTitle)}</h3>
        <p className="mk-cover__body">{tx(l, bookText.backBody)}</p>
        <Button href={localePath(l, "/contact/?topic=demo")} size="large">
          {tx(l, bookText.backCta)}
        </Button>
      </div>
    );
  if (face === "backcover")
    body = (
      <div className="mk-page__inner mk-backcover">
        <img src="/brand/wakeelk-mark.png" alt="" width={48} height={48} />
        <p>wakeelk.org</p>
      </div>
    );
  const folioShown = face !== "cover" && face !== "back" && face !== "backcover";
  return (
    <>
      {body}
      {folioShown ? <span className="mk-page__folio">{folio}</span> : null}
    </>
  );
}

/** The book's drawn size and the room its controls and margins need around it, in CSS pixels. */
const BOOK_W = 1080;
const BOOK_H = 800;
const BOOK_CHROME = 132;
const BOOK_MIN_ZOOM = 0.62;

export function PricingBook() {
  const l = useLocale();
  const t = useStrings().pricing;
  const [billing, setBilling] = useState<Billing>("monthly");
  const [turned, setTurned] = useState(0);
  const leaves = useRef<(HTMLDivElement | null)[]>([]);
  const bookEl = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const dragX = useRef<number | null>(null);
  const rtl = l === "ar";
  const annual = billing === "annual";

  /*
   * The book is drawn at 1080 × 800 and zoomed to fit the window, so a laptop screen shows it
   * whole with its controls (owner, 2026-12-11: "the book doesn't fit").
   */
  useEffect(() => {
    const section = bookEl.current?.parentElement;
    if (!section) return;
    const fit = () => {
      const byHeight = (window.innerHeight - BOOK_CHROME) / BOOK_H;
      const byWidth = section.clientWidth / BOOK_W;
      const zoom = Math.max(BOOK_MIN_ZOOM, Math.min(1, byHeight, byWidth));
      section.style.setProperty("--book-zoom", zoom.toFixed(3));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(section);
    window.addEventListener("resize", fit);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, []);

  // Turn the leaves between the shown state and the new one, one after another.
  // Closed on its front cover at first: centre the book on the cover before anything moves.
  useEffect(() => {
    if (bookEl.current) animate(bookEl.current, { x: rtl ? "25%" : "-25%" }, instant);
  }, [rtl]);

  /*
   * Every leaf heads for where it belongs for the current page, from wherever it is now: a quick
   * second turn takes over an unfinished one instead of leaving a leaf half-turned. Leaves that
   * change side turn one after another, nearest the reader first.
   */
  useEffect(() => {
    const from = shown.current;
    shown.current = turned;
    if (from === turned) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const angle = rtl ? 180 : -180;
    const forward = turned > from;
    const controls: ReturnType<typeof animate>[] = [];
    const order = FACES.map((_, i) => i);
    if (!forward) order.reverse();
    let k = 0;
    for (const i of order) {
      const leaf = leaves.current[i];
      if (!leaf) continue;
      const target = i < turned ? angle : 0;
      const changing = forward ? i >= from && i < turned : i >= turned && i < from;
      if (changing) leaf.style.zIndex = String(LEAVES * 3 - k);
      const c = animate(
        leaf,
        { rotateY: target },
        reduce ? instant : { ...B.turn, delay: changing ? k * B.cascade : 0 },
      );
      if (changing) k += 1;
      // Settle on the stacking order of its new side: turned leaves pile up on the left.
      c.then(() => {
        leaf.style.zIndex = String(i < turned ? i + 1 : LEAVES - i + 1);
      });
      controls.push(c);
    }
    if (bookEl.current) {
      // Closed on the front cover, the book sits on its cover; closed on the back, likewise.
      const shift = turned === 0 ? -25 : turned === LEAVES ? 25 : 0;
      controls.push(animate(bookEl.current, { x: `${rtl ? -shift : shift}%` }, reduce ? instant : B.slide));
    }
    return () => {
      for (const c of controls) c.stop();
    };
  }, [turned, rtl]);

  useEffect(() => {
    if (!thumb.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const c = animate(
      thumb.current,
      { x: annual ? (rtl ? "-100%" : "100%") : "0%" },
      reduce ? instant : indicator.spring,
    );
    return () => c.stop();
  }, [annual, rtl]);

  const go = (to: number) => setTurned(Math.max(0, Math.min(LEAVES, to)));
  const next = () => go(turned + 1);
  const prev = () => go(turned - 1);
  const onKey = (e: KeyboardEvent) => {
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === forward) {
      e.preventDefault();
      next();
    } else if (e.key === back) {
      e.preventDefault();
      prev();
    }
  };
  // A click on a page turns it, unless it lands on a link or a button.
  const onPageClick = (leafIndex: number, side: "front" | "back") => (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest("a, button")) return;
    if (side === "front" && leafIndex === turned) next();
    if (side === "back" && leafIndex === turned - 1) prev();
  };
  const onPointerDown = (e: PointerEvent) => {
    dragX.current = e.clientX;
  };
  const onPointerUp = (e: PointerEvent) => {
    if (dragX.current === null) return;
    const dx = e.clientX - dragX.current;
    dragX.current = null;
    if (Math.abs(dx) < B.swipe) return;
    const forward = rtl ? dx > 0 : dx < 0;
    if (forward) next();
    else prev();
  };

  // Which real pages are open: the counter, the inert flags and the announcement read this.
  const left = turned > 0 ? FACES[turned - 1]?.[1] : undefined;
  const right = turned < LEAVES ? FACES[turned]?.[0] : undefined;
  const open = [left, right].filter((f): f is Face => f !== undefined && f !== "backcover");
  const pageNo = (f: Face) => ORDER.indexOf(f) + 1;
  // Closed on the back cover, the counter stays on the last page.
  const label = open.length ? open.map((f) => pageNo(f)).join("–") : String(ORDER.length);

  return (
    <div className="mk-pricing" data-billing={billing}>
      <fieldset className="mk-billing">
        <legend className="mk-sr-only">{t.group}</legend>
        <span ref={thumb} className="mk-billing__thumb" aria-hidden="true" />
        <button
          type="button"
          className="mk-billing__option"
          aria-pressed={!annual}
          onClick={() => setBilling("monthly")}
        >
          {t.monthly}
        </button>
        <button type="button" className="mk-billing__option" aria-pressed={annual} onClick={() => setBilling("annual")}>
          {t.annual} <span className="mk-billing__save">{t.save}</span>
        </button>
      </fieldset>
      <p className="mk-sr-only" aria-live="polite">
        {annual ? t.showingAnnual : t.showingMonthly}
      </p>

      {/* Wide screens: the book. */}
      <section
        className="mk-flipbook"
        aria-label={tx(l, bookText.bookLabel)}
        aria-roledescription="book"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the book takes arrow keys to turn its pages.
        tabIndex={0}
        onKeyDown={onKey}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        <div ref={bookEl} className="mk-flipbook__book" data-turned={turned}>
          {FACES.map(([front, back], i) => {
            const isTurned = i < turned;
            return (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the four leaves are fixed.
                key={i}
                ref={(el) => {
                  leaves.current[i] = el;
                }}
                className="mk-leaf"
                style={{ zIndex: isTurned ? i + 1 : LEAVES - i + 1 }}
              >
                {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut for the Next and Previous buttons. */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: the book itself takes the arrow keys. */}
                <div
                  className={`mk-page mk-page--front mk-page--${front}`}
                  inert={front !== right}
                  onClick={onPageClick(i, "front")}
                >
                  <PageContent face={front} billing={billing} folio={pageNo(front)} />
                </div>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer shortcut for the Next and Previous buttons. */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: the book itself takes the arrow keys. */}
                <div
                  className={`mk-page mk-page--back mk-page--${back}`}
                  inert={back !== left}
                  onClick={onPageClick(i, "back")}
                >
                  <PageContent face={back} billing={billing} folio={pageNo(back)} />
                </div>
              </div>
            );
          })}
        </div>
        <div className="mk-flipbook__controls">
          <button type="button" className="mk-flipbook__arrow" onClick={prev} disabled={turned === 0}>
            <ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />
            <span className="mk-sr-only">{tx(l, bookText.previous)}</span>
          </button>
          <p className="mk-flipbook__count" aria-live="polite">
            {tx(l, bookText.page)} {label} {tx(l, bookText.of)} {ORDER.length}
          </p>
          <button type="button" className="mk-flipbook__arrow" onClick={next} disabled={turned === LEAVES}>
            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />
            <span className="mk-sr-only">{tx(l, bookText.next)}</span>
          </button>
        </div>
      </section>

      {/* Phones: the same pages as a strip you swipe through. */}
      <section className="mk-pagestrip" aria-label={tx(l, bookText.bookLabel)}>
        {ORDER.map((f) => (
          <div key={f} className={`mk-page mk-page--strip mk-page--${f}`}>
            <PageContent face={f} billing={billing} folio={pageNo(f)} />
          </div>
        ))}
      </section>
      <p className="mk-pricing__note mk-small mk-muted">{t.byokNote}</p>
    </div>
  );
}
