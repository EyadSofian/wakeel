import { ArrowRight, Check, Clock } from "lucide-react";
import { animate, inView } from "motion";
import { useEffect, useRef, useState } from "react";
import type { Billing } from "../../content/commercial";
import { useLivePlans } from "../../content/live-plans";
import { useStrings } from "../../content/localized";
import { type PlanView, planViews } from "../../content/plan-view";
import { bookText, planName, sheetText, tx } from "../../content/plans";
import { formatMoney, livePriceView } from "../../content/pricing";
import { localePath, useLocale } from "../../i18n";
import { indicator, instant, priceTurn, sheetIn } from "../../motion";
import { Button } from "../Button";
import "./pricing.css";

/*
 * The plan sheet (owner, 2026-12-12: the price book hid the plans behind seven pages and read as
 * weak). The book's spirit stays: the plans are joined pages of one sheet, the last page is dark,
 * and switching monthly/annual turns the figures like a page edge. What changes is that every plan
 * is readable at once, side by side, with Enterprise as a full-width solid strip under the sheet.
 *
 * Columns share rows through CSS subgrid, so names, prices, buttons and allowances line up across
 * plans whatever the length of the copy.
 */

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The figure for one plan. Tabular numerals in a box of reserved width (pricing.css), so a figure
 * that changes when the live catalogue arrives, or when billing switches, moves nothing around it.
 */
function Price({ plan, billing }: { plan: PlanView; billing: Billing }) {
  const l = useLocale();
  const t = useStrings().pricing;
  const v = livePriceView(plan.price, billing);
  const money = (n: number) => formatMoney(n, plan.price.currency);
  return (
    <div className="mk-price" data-price>
      {v === null ? (
        <p className="mk-price__value mk-price__value--text">{tx(l, bookText.enterpriseCta)}</p>
      ) : (
        <p className="mk-price__value" dir="ltr">
          {money(v.perMonth)}
          <span className="mk-price__unit">{t.perMonth}</span>
        </p>
      )}
      <p className="mk-price__label">
        {v !== null && v.chargedYearly !== null && v.savingYearly !== null
          ? t.chargedYearly(money(v.chargedYearly), money(v.savingYearly))
          : t.billedMonthly}
      </p>
    </div>
  );
}

function PlanColumn({ plan, billing }: { plan: PlanView; billing: Billing }) {
  const l = useLocale();
  const t = useStrings().pricing;
  const n = (v: number) => new Intl.NumberFormat(l === "ar" ? "ar-EG" : "en-US").format(v);
  return (
    <article className="mk-sheet__plan" data-plan={plan.id} data-featured={plan.featured ? "" : undefined}>
      <header className="mk-sheet__head">
        <div className="mk-sheet__name">
          <h3 className="mk-display-3">{tx(l, plan.name)}</h3>
          {plan.featured ? <span className="mk-tier__flag">{t.forAgencies}</span> : null}
        </div>
        <p className="mk-sheet__audience">{tx(l, plan.audience)}</p>
      </header>
      <Price plan={plan} billing={billing} />
      <Button
        href={localePath(l, `/contact/?topic=${plan.cta.topic}`)}
        variant={plan.featured ? "primary" : "secondary"}
        className="mk-sheet__cta"
      >
        {tx(l, plan.cta.label)}
      </Button>
      <dl className="mk-sheet__allowances">
        {plan.allowances.map((a) => (
          <div key={a.label.en}>
            <dt>{tx(l, a.label)}</dt>
            <dd>{a.value === null ? t.noAgentLimit : `${n(a.value)}${a.unit ? ` ${tx(l, a.unit)}` : ""}`}</dd>
          </div>
        ))}
      </dl>
      <div className="mk-sheet__features">
        <p className="mk-tier__subhead">
          {plan.inherits ? t.everythingIn(tx(l, planName(plan.inherits))) : t.includes}
        </p>
        <ul className="mk-tier__features">
          {plan.features.map((f) => (
            <li key={f.text.en} data-status={f.status}>
              {f.status === "available" ? (
                <Check size={16} strokeWidth={2} aria-hidden="true" className="mk-tier__tick" />
              ) : (
                <Clock size={16} strokeWidth={1.75} aria-hidden="true" className="mk-tier__soon" />
              )}
              <span>
                {tx(l, f.text)}
                {f.status === "planned" ? <span className="mk-tier__planned">{t.planned}</span> : null}
              </span>
            </li>
          ))}
          <li data-status="available">
            <Check size={16} strokeWidth={2} aria-hidden="true" className="mk-tier__tick" />
            <span>{tx(l, plan.support)}</span>
          </li>
        </ul>
      </div>
    </article>
  );
}

export function PricingPlans() {
  const l = useLocale();
  const t = useStrings().pricing;
  const plans = planViews(useLivePlans());
  // The toggle names the largest annual saving on the sheet, from the catalogue's prices.
  const saving = Math.max(0, ...plans.map((p) => livePriceView(p.price, "annual")?.discountPercent ?? 0));
  const [billing, setBilling] = useState<Billing>("monthly");
  // The billing the figures show; it trails `billing` while the old figures turn away.
  const [shown, setShown] = useState<Billing>("monthly");
  const thumb = useRef<HTMLSpanElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const turning = useRef(false);
  const rtl = l === "ar";
  const annual = billing === "annual";

  useEffect(() => {
    if (!thumb.current) return;
    const c = animate(
      thumb.current,
      { x: annual ? (rtl ? "-100%" : "100%") : "0%" },
      reduced() ? instant : indicator.spring,
    );
    return () => c.stop();
  }, [annual, rtl]);

  // Turn the old figures away, one plan after the next, then show the new ones.
  useEffect(() => {
    if (billing === shown) return;
    const figures = [...(sheet.current?.querySelectorAll<HTMLElement>("[data-price]") ?? [])];
    if (reduced() || figures.length === 0) {
      setShown(billing);
      return;
    }
    let live = true;
    const controls = figures.map((el, i) =>
      animate(el, { rotateX: priceTurn.angle, opacity: 0 }, { ...priceTurn.out, delay: i * priceTurn.cascade }),
    );
    Promise.all(controls).then(() => {
      if (!live) return;
      turning.current = true;
      setShown(billing);
    });
    return () => {
      live = false;
      for (const c of controls) c.stop();
    };
  }, [billing, shown]);

  // …and turn the new figures in from the other side of the edge.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the shown billing changes.
  useEffect(() => {
    if (!turning.current) return;
    turning.current = false;
    const figures = [...(sheet.current?.querySelectorAll<HTMLElement>("[data-price]") ?? [])];
    const controls = figures.map((el, i) =>
      animate(
        el,
        { rotateX: [-priceTurn.angle, 0], opacity: [0, 1] },
        { ...priceTurn.in, delay: i * priceTurn.cascade },
      ),
    );
    return () => {
      for (const c of controls) c.stop();
    };
  }, [shown]);

  // The columns rise in together the first time the sheet comes into view, unless it is already
  // on screen when the page loads (nothing a reader is looking at ever moves on its own).
  useEffect(() => {
    const el = sheet.current;
    if (!el || reduced()) return;
    const box = el.getBoundingClientRect();
    if (box.top < window.innerHeight) return;
    const columns = [...el.children] as HTMLElement[];
    for (const c of columns) {
      c.style.opacity = "0";
      c.style.transform = `translateY(${sheetIn.rise}px)`;
    }
    const stop = inView(
      el,
      () => {
        columns.forEach((c, i) => {
          animate(c, { opacity: 1, y: [sheetIn.rise, 0] }, { ...sheetIn.spring, delay: i * sheetIn.stagger });
        });
        stop();
      },
      { amount: 0.1 },
    );
    return stop;
  }, []);

  return (
    <div className="mk-pricing" data-billing={billing} data-reveal-skip>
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
          {t.annual} {saving > 0 ? <span className="mk-billing__save">{t.save(saving)}</span> : null}
        </button>
      </fieldset>
      <p className="mk-sr-only" aria-live="polite">
        {annual ? t.showingAnnual : t.showingMonthly}
      </p>

      <div ref={sheet} className="mk-sheet">
        {plans.map((p) => (
          <PlanColumn key={p.id} plan={p} billing={shown} />
        ))}
      </div>

      <section className="mk-enterprise" aria-labelledby="enterprise-strip-title">
        <div className="mk-enterprise__copy">
          <p className="mk-enterprise__kicker">{tx(l, sheetText.enterpriseKicker)}</p>
          <h3 id="enterprise-strip-title" className="mk-display-3">
            {tx(l, bookText.enterpriseTitle)}
          </h3>
          <p>{tx(l, sheetText.enterpriseBody)}</p>
        </div>
        <ul className="mk-enterprise__points">
          {sheetText.enterprisePoints[l].map((p) => (
            <li key={p}>
              <Check size={16} strokeWidth={2.25} aria-hidden="true" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
        <a className="mk-enterprise__cta" href={localePath(l, "/contact/?topic=enterprise")}>
          {tx(l, bookText.enterpriseCta)}
          <ArrowRight size={18} strokeWidth={2} aria-hidden="true" className="mk-flip-rtl" />
        </a>
      </section>

      <div className="mk-every">
        <p className="mk-every__title">{tx(l, bookText.everyPlan)}</p>
        <ul className="mk-every__list">
          {bookText.howPoints[l].map((p) => (
            <li key={p}>
              <Check size={16} strokeWidth={2} aria-hidden="true" />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="mk-pricing__note mk-small mk-muted">{t.modelsNote}</p>
    </div>
  );
}
