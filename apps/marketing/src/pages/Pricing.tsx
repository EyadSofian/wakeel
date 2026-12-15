import { Check, Clock, Minus } from "lucide-react";
import { Fragment } from "react";
import { Button } from "../components/Button";
import { PricingPlans } from "../components/pricing/PricingPlans";
import { Checklist, CtaBand, FaqList, SectionHead } from "../components/Sections";
import { useLivePlans } from "../content/live-plans";
import { faqsFor, useStrings } from "../content/localized";
import { pages } from "../content/pages";
import { featuresOf, planViews } from "../content/plan-view";
import { addOns, agencyDescription, sheetText, tx } from "../content/plans";
import { formatMoney, formatUsd, livePriceView } from "../content/pricing";
import { localePath, useLocale, useT } from "../i18n";

export function PricingPage() {
  const l = useLocale();
  const c = useT(pages).pricing;
  const t = useStrings().pricing;
  const n = (v: number) => new Intl.NumberFormat(l === "ar" ? "ar-EG" : "en-US").format(v);
  // The same live catalogue the sheet shows (one request per page), so the two never disagree.
  const catalog = planViews(useLivePlans());
  const agency = catalog.find((p) => p.id === "agency");
  return (
    <>
      <section className="mk-page-hero mk-section--tint">
        <div className="mk-container">
          <SectionHead level={1} center kicker={c.kicker} title={c.title} lead={c.lead} />
          <PricingPlans />
        </div>
      </section>

      <section className="mk-section mk-section--surface" aria-labelledby="compare-title">
        <div className="mk-container">
          <SectionHead id="compare-title" title={c.compareTitle} lead={c.compareLead} />
          <div className="mk-matrix-wrap">
            <table className="mk-matrix">
              <caption className="mk-sr-only">{c.compareTitle}</caption>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="mk-sr-only">{c.feature}</span>
                  </th>
                  {catalog.map((p) => (
                    <th key={p.id} scope="col" data-featured={p.featured ? "" : undefined}>
                      <span className="mk-matrix__plan">
                        <strong>{tx(l, p.name)}</strong>
                        <span dir="ltr">
                          {(() => {
                            const v = livePriceView(p.price, "monthly");
                            return v === null ? null : `${formatMoney(v.perMonth, p.price.currency)}${t.perMonth}`;
                          })()}
                        </span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="mk-matrix__group">
                  <th scope="rowgroup" colSpan={catalog.length + 1}>
                    {tx(l, sheetText.groups.allowances)}
                  </th>
                </tr>
                {(agency?.allowances ?? []).map((a) => (
                  <tr key={a.label.en}>
                    <th scope="row">{tx(l, a.label)}</th>
                    {catalog.map((p) => {
                      const mine = p.allowances.find((x) => x.label.en === a.label.en);
                      return (
                        <td key={p.id} className="mk-matrix__num" data-featured={p.featured ? "" : undefined}>
                          {!mine ? (
                            <Minus size={16} className="mk-matrix__no" aria-label={c.notIncluded} />
                          ) : mine.value === null ? (
                            t.noAgentLimit
                          ) : (
                            `${n(mine.value)}${mine.unit ? ` ${tx(l, mine.unit)}` : ""}`
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {catalog
                  .filter((owner) => owner.known)
                  .map((owner) => (
                    <Fragment key={owner.id}>
                      <tr className="mk-matrix__group">
                        <th scope="rowgroup" colSpan={catalog.length + 1}>
                          {tx(l, sheetText.groups[owner.id as keyof typeof sheetText.groups])}
                        </th>
                      </tr>
                      {owner.features.map((f) => (
                        <tr key={f.text.en}>
                          <th scope="row">
                            {tx(l, f.text)}
                            {f.status === "planned" ? <span className="mk-tier__planned">{c.plannedShort}</span> : null}
                          </th>
                          {catalog.map((p) => {
                            const has = featuresOf(p, catalog).some((x) => x.text.en === f.text.en);
                            return (
                              <td key={p.id} data-featured={p.featured ? "" : undefined}>
                                {!has ? (
                                  <Minus size={16} className="mk-matrix__no" aria-label={c.notIncluded} />
                                ) : f.status === "planned" ? (
                                  <Clock size={16} className="mk-matrix__soon" aria-label={c.plannedShort} />
                                ) : (
                                  <Check
                                    size={18}
                                    strokeWidth={2.25}
                                    className="mk-matrix__yes"
                                    aria-label={c.included}
                                  />
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {agency ? (
        <section className="mk-section" aria-labelledby="agency-title">
          <div className="mk-container mk-split">
            <div className="mk-split__copy">
              <p className="mk-kicker">{tx(l, agency.name)}</p>
              <h2 id="agency-title" className="mk-display-2">
                {agency.headline ? tx(l, agency.headline) : c.agencyTitle}
              </h2>
              <p className="mk-lead">{tx(l, agencyDescription)}</p>
            </div>
            <div className="mk-split__copy">
              <h3 className="mk-display-3">{c.agencyTitle}</h3>
              <Checklist items={c.agencyPoints} />
            </div>
          </div>
        </section>
      ) : null}

      <section className="mk-section mk-section--surface" aria-labelledby="addons-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="addons-title" className="mk-display-2">
              {c.addonsTitle}
            </h2>
            <p className="mk-muted">{c.addonsBody}</p>
          </div>
          <table className="mk-table">
            <caption className="mk-sr-only">{c.addonsTitle}</caption>
            <thead>
              <tr>
                <th scope="col">{c.addon}</th>
                <th scope="col">{c.price}</th>
              </tr>
            </thead>
            <tbody>
              {addOns.map((a) => (
                <tr key={a.name.en}>
                  <th scope="row">{tx(l, a.name)}</th>
                  <td>
                    <span dir="ltr">{formatUsd(a.price)}</span> {tx(l, a.per)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mk-section" aria-labelledby="others-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="others-title" className="mk-display-3">
              {c.othersTitle}
            </h2>
            <p className="mk-muted">{c.othersBody}</p>
          </div>
          <div className="mk-split__copy">
            <h2 className="mk-display-3">{c.enterpriseTitle}</h2>
            <p className="mk-muted">{c.enterpriseBody}</p>
            <p>
              <Button href={localePath(l, "/contact/?topic=enterprise")} variant="secondary">
                {c.enterpriseCta}
              </Button>
            </p>
          </div>
        </div>
      </section>

      <section className="mk-section mk-section--surface">
        <div className="mk-container">
          <div className="mk-split__copy mk-buy">
            <h2 className="mk-display-3">{c.buyTitle}</h2>
            <p className="mk-muted">{c.buyBody}</p>
          </div>
          <FaqList faqs={faqsFor(l).pricing} title={c.faqTitle} />
        </div>
      </section>
      <CtaBand />
    </>
  );
}
