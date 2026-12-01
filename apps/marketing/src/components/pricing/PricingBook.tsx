import { animate } from "motion";
import { useEffect, useRef, useState } from "react";
import { type Billing, type Plan, plans } from "../../content/commercial";
import { claimFor, planFor, useStrings } from "../../content/localized";
import { formatUsd, priceView } from "../../content/pricing";
import { localePath, useLocale } from "../../i18n";
import { indicator, instant, pageTurn } from "../../motion";
import { Button } from "../Button";
import { Checklist } from "../Sections";
import "./pricing.css";

function PriceBlock({ plan, billing }: { plan: Plan; billing: Billing }) {
  const t = useStrings().pricing;
  if (plan.price.kind === "quote") {
    return (
      <div className="mk-price">
        <p className="mk-price__value mk-price__value--text">{t.contactSales}</p>
        <p className="mk-price__label">{billing === "annual" ? t.customAnnual : t.customQuote}</p>
      </div>
    );
  }
  const v = priceView(plan.price, billing);
  return (
    <div className="mk-price">
      <p className="mk-price__value" dir="ltr">
        {formatUsd(v.perMonth)}
        <span className="mk-price__unit">{t.perMonth}</span>
      </p>
      {v.chargedYearly !== null && v.savingYearly !== null ? (
        <p className="mk-price__label">
          {t.chargedYearly(formatUsd(v.chargedYearly), formatUsd(v.savingYearly), v.discountPercent)}
        </p>
      ) : (
        <p className="mk-price__label">{t.billedMonthly}</p>
      )}
    </div>
  );
}

function PlanCard({ plan, billing, edge }: { plan: Plan; billing: Billing; edge: "start" | "end" | "full" }) {
  const l = useLocale();
  const t = useStrings().pricing;
  const text = planFor(l, plan);
  return (
    <article className="mk-plan" data-edge={edge} data-plan={plan.id}>
      <div className="mk-plan__head">
        <h3 className="mk-display-3">{text.name}</h3>
        <p className="mk-muted">{text.summary}</p>
      </div>
      <PriceBlock plan={plan} billing={billing} />
      <Button
        href={localePath(l, plan.cta.href)}
        variant={plan.id === "standard" ? "primary" : "secondary"}
        size="large"
        className="mk-plan__cta"
      >
        {text.cta}
      </Button>
      <div className="mk-plan__body">
        {plan.inherits ? (
          <p className="mk-plan__subhead">{t.everything}</p>
        ) : (
          <p className="mk-plan__subhead">{t.capabilities}</p>
        )}
        {plan.capabilities.length > 0 ? (
          <Checklist items={plan.capabilities.map((id) => claimFor(l, id).name)} />
        ) : null}
        <Checklist items={text.terms} />
      </div>
    </article>
  );
}

const standard = plans.find((p) => p.id === "standard");
const enterprise = plans.find((p) => p.id === "enterprise");

/**
 * Monthly / Annual pricing with a page turn (owner brief §5; an original reimplementation of the
 * described KurawaPricing behaviour). From 810 px the plans sit on two facing pages: Standard on the
 * left, Enterprise on the right. Switching billing turns the right-hand leaf over the spine: its front
 * is Enterprise monthly and its back is Standard annual; underneath it waits Enterprise annual. Both
 * faces therefore always show both plans. Below 810 px, and with reduced motion, the plans swap
 * instantly. Hidden faces are `inert`, so focus never lands on them.
 */
export function PricingBook() {
  const l = useLocale();
  const t = useStrings().pricing;
  const [billing, setBilling] = useState<Billing>("monthly");
  const leaf = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const first = useRef(true);

  useEffect(() => {
    // The section is static on load: nothing moves until the visitor switches.
    if (first.current) {
      first.current = false;
      return;
    }
    const wide = window.matchMedia(`(min-width: ${pageTurn.minWidth}px)`).matches;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const annual = billing === "annual";
    const controls = [
      leaf.current
        ? animate(
            leaf.current,
            { rotateY: annual ? (l === "ar" ? 180 : -180) : 0 },
            wide && !reduce ? pageTurn.spring : instant,
          )
        : null,
      thumb.current
        ? animate(
            thumb.current,
            { x: annual ? (l === "ar" ? "-100%" : "100%") : "0%" },
            wide && !reduce ? indicator.spring : instant,
          )
        : null,
    ];
    return () => {
      // A new switch takes over from wherever this one is: stop, do not jump to the end.
      for (const c of controls) c?.stop();
    };
  }, [billing, l]);

  if (!standard || !enterprise) return null;
  const annual = billing === "annual";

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

      {/* Wide layout: the book. */}
      <div className="mk-book">
        <div className="mk-book__page mk-book__page--left" inert={annual}>
          <PlanCard plan={standard} billing="monthly" edge="start" />
        </div>
        <div className="mk-book__page mk-book__page--right" inert={!annual}>
          <PlanCard plan={enterprise} billing="annual" edge="end" />
        </div>
        <div ref={leaf} className="mk-book__leaf">
          <div className="mk-book__face mk-book__face--front" inert={annual}>
            <PlanCard plan={enterprise} billing="monthly" edge="end" />
          </div>
          <div className="mk-book__face mk-book__face--back" inert={!annual}>
            <PlanCard plan={standard} billing="annual" edge="start" />
          </div>
        </div>
      </div>

      {/* Narrow layout: plain cards that swap instantly. */}
      <div className="mk-phone">
        <div className="mk-phone__set" hidden={annual}>
          <PlanCard plan={standard} billing="monthly" edge="full" />
          <PlanCard plan={enterprise} billing="monthly" edge="full" />
        </div>
        <div className="mk-phone__set" hidden={!annual}>
          <PlanCard plan={standard} billing="annual" edge="full" />
          <PlanCard plan={enterprise} billing="annual" edge="full" />
        </div>
      </div>
    </div>
  );
}
