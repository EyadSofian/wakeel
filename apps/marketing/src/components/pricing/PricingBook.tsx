import { Check, Clock } from "lucide-react";
import { animate } from "motion";
import { useEffect, useRef, useState } from "react";
import type { Billing } from "../../content/commercial";
import { useStrings } from "../../content/localized";
import { type CatalogPlan, catalog, planName, tx } from "../../content/plans";
import { formatUsd, priceView } from "../../content/pricing";
import { localePath, useLocale } from "../../i18n";
import { indicator, instant, pageTurn } from "../../motion";
import { Button } from "../Button";
import "./pricing.css";

function Price({ plan, billing }: { plan: CatalogPlan; billing: Billing }) {
  const t = useStrings().pricing;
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

/** One face of a plan's leaf: the whole card at one billing period. */
function PlanFace({ plan, billing }: { plan: CatalogPlan; billing: Billing }) {
  const l = useLocale();
  const t = useStrings().pricing;
  const n = (v: number) => new Intl.NumberFormat(l === "ar" ? "ar-EG" : "en-US").format(v);
  return (
    <article className="mk-tier" data-plan={plan.id} data-featured={plan.featured ? "" : undefined}>
      <header className="mk-tier__head">
        <div className="mk-tier__name">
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
        size="large"
        className="mk-tier__cta"
      >
        {tx(l, plan.cta.label)}
      </Button>
      <dl className="mk-tier__allowances">
        {plan.allowances.map((a) => (
          <div key={a.label.en} className="mk-tier__allowance">
            <dt>{tx(l, a.label)}</dt>
            <dd>{a.value === null ? t.noAgentLimit : `${n(a.value)}${a.unit ? ` ${tx(l, a.unit)}` : ""}`}</dd>
          </div>
        ))}
      </dl>
      <div className="mk-tier__body">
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

/**
 * Monthly / Annual with a page turn (owner brief §5, continued for three plans on 2026-12-11). Each
 * plan is a leaf: its front is the monthly card and its back the annual one. Switching turns the
 * leaves over one after another, like pages; with reduced motion they swap instantly. The hidden
 * face is `inert`, so focus and screen readers only meet the prices on show.
 */
export function PricingBook() {
  const l = useLocale();
  const t = useStrings().pricing;
  const [billing, setBilling] = useState<Billing>("monthly");
  const leaves = useRef<(HTMLDivElement | null)[]>([]);
  const thumb = useRef<HTMLSpanElement>(null);
  const first = useRef(true);

  useEffect(() => {
    // Static on load: nothing moves until the visitor switches.
    if (first.current) {
      first.current = false;
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const annual = billing === "annual";
    const turn = l === "ar" ? 180 : -180;
    const controls = [
      ...leaves.current.map((leaf, i) =>
        leaf
          ? animate(
              leaf,
              { rotateY: annual ? turn : 0 },
              reduce ? instant : { ...pageTurn.spring, delay: i * pageTurn.cascade },
            )
          : null,
      ),
      thumb.current
        ? animate(
            thumb.current,
            { x: annual ? (l === "ar" ? "-100%" : "100%") : "0%" },
            reduce ? instant : indicator.spring,
          )
        : null,
    ];
    return () => {
      // A new switch takes over from wherever this one is: stop, do not jump to the end.
      for (const c of controls) c?.stop();
    };
  }, [billing, l]);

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

      <div className="mk-tiers">
        {catalog.map((plan, i) => (
          <div key={plan.id} className="mk-tiers__slot" data-featured={plan.featured ? "" : undefined}>
            <div
              ref={(el) => {
                leaves.current[i] = el;
              }}
              className="mk-leaf"
            >
              <div className="mk-leaf__face mk-leaf__face--front" inert={annual}>
                <PlanFace plan={plan} billing="monthly" />
              </div>
              <div className="mk-leaf__face mk-leaf__face--back" inert={!annual}>
                <PlanFace plan={plan} billing="annual" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <p className="mk-pricing__note mk-small mk-muted">{t.byokNote}</p>
    </div>
  );
}
