import { PricingBook } from "../components/pricing/PricingBook";
import { CtaBand, FaqList, SectionHead } from "../components/Sections";
import { plans } from "../content/commercial";
import { claimFor, faqsFor } from "../content/localized";
import { pages } from "../content/pages";
import { useLocale, useT } from "../i18n";

const standard = plans.find((p) => p.id === "standard");

export function PricingPage() {
  const l = useLocale();
  const c = useT(pages).pricing;
  return (
    <>
      <section className="mk-page-hero mk-section--tint">
        <div className="mk-container">
          <SectionHead level={1} center kicker={c.kicker} title={c.title} lead={c.lead} />
          <PricingBook />
        </div>
      </section>

      <section className="mk-section mk-section--surface" aria-labelledby="included-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="included-title" className="mk-display-2">
              {c.todayTitle}
            </h2>
            <p className="mk-muted">{c.todayBody}</p>
          </div>
          <table className="mk-table">
            <caption className="mk-sr-only">{c.caption}</caption>
            <thead>
              <tr>
                <th scope="col">{c.capability}</th>
                <th scope="col">{c.whatItDoes}</th>
              </tr>
            </thead>
            <tbody>
              {(standard?.capabilities ?? []).map((id) => (
                <tr key={id}>
                  <th scope="row">{claimFor(l, id).name}</th>
                  <td>{claimFor(l, id).wording}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mk-section" aria-labelledby="not-included-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="not-included-title" className="mk-display-3">
              {c.othersTitle}
            </h2>
            <p className="mk-muted">{c.othersBody}</p>
          </div>
          <div className="mk-split__copy">
            <h2 className="mk-display-3">{c.buyTitle}</h2>
            <p className="mk-muted">{c.buyBody}</p>
          </div>
        </div>
      </section>

      <section className="mk-section mk-section--surface">
        <div className="mk-container">
          <FaqList faqs={faqsFor(l).pricing} title={c.faqTitle} />
        </div>
      </section>
      <CtaBand />
    </>
  );
}
