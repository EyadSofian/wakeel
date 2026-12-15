import { Button } from "../components/Button";
import { VibeHero } from "../components/hero/VibeHero";
import { HandoffTimeline, KnowledgeDemo } from "../components/home/Illustrations";
import { Icon } from "../components/Icon";
import { PricingPlans } from "../components/pricing/PricingPlans";
import { Checklist, CtaBand, FaqList, ProductFigure, SectionHead } from "../components/Sections";
import { SolutionArt } from "../components/SolutionArt";
import { agency, arabic, control, handoff, steps, tx } from "../content/home";
import { integration, integrations, logoFor, SHOWCASE } from "../content/integrations";
import { faqsFor, solutionsFor, useStrings } from "../content/localized";
import { localePath, useLocale } from "../i18n";

/** Three columns of the showcase, each a loop that drifts up or down (owner, 2026-12-11). */
const COLUMNS = [0, 1, 2].map((c) => SHOWCASE.filter((_, i) => i % 3 === c));

function Logos() {
  const s = useStrings();
  const l = useLocale();
  return (
    <section className="mk-section mk-logos" aria-labelledby="stack-title">
      <div className="mk-container">
        <div className="mk-band">
          <div className="mk-band__copy">
            <h2 id="stack-title" className="mk-display-2">
              {s.logos.title}
            </h2>
            <p className="mk-lead mk-muted">{s.logos.lead(integrations.length)}</p>
            <div className="mk-hero__ctas">
              <Button href={localePath(l, "/integrations/")}>{s.logos.all}</Button>
            </div>
            <p className="mk-small mk-muted">{s.logos.note}</p>
          </div>
          <div className="mk-band__columns" aria-hidden="true">
            {COLUMNS.map((ids, c) => (
              <ul key={ids.join()} className="mk-band__column" data-column={c}>
                {[...ids, ...ids].map((id, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list repeats once for a seamless loop.
                  <li key={`${id}-${i}`} className="mk-band__chip">
                    <img src={logoFor(integration(id)) ?? ""} alt="" width={40} height={40} loading="lazy" />
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** 01 · 02 · 03: each step a real screen of the Studio. */
function Steps() {
  const l = useLocale();
  return (
    <section className="mk-section" aria-labelledby="steps-title">
      <div className="mk-container">
        <SectionHead
          id="steps-title"
          kicker={tx(l, steps.kicker)}
          title={tx(l, steps.title)}
          lead={tx(l, steps.lead)}
        />
        <ol className="mk-howto">
          {steps.items.map((step) => (
            <li key={step.n} className="mk-howto__item">
              <div className="mk-howto__copy">
                <span className="mk-howto__n">{step.n}</span>
                <h3 className="mk-display-3">{tx(l, step.title)}</h3>
                <p className="mk-muted">{tx(l, step.body)}</p>
              </div>
              <ProductFigure id={step.shot} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Handoff() {
  const l = useLocale();
  return (
    <section className="mk-section mk-section--tint" aria-labelledby="handoff-title">
      <div className="mk-container">
        <SectionHead
          id="handoff-title"
          kicker={tx(l, handoff.kicker)}
          title={tx(l, handoff.title)}
          lead={tx(l, handoff.lead)}
        />
        <div className="mk-cards3">
          {handoff.cards.map((c, i) => (
            <article key={c.title.en} className="mk-cards3__card">
              <span className="mk-cards3__n">{`0${i + 1}`}</span>
              <h3 className="mk-title">{tx(l, c.title)}</h3>
              <p className="mk-muted">{tx(l, c.body)}</p>
            </article>
          ))}
        </div>
        <div className="mk-split mk-section-tight-top">
          <ProductFigure id="build-graph" />
          <HandoffTimeline />
        </div>
      </div>
    </section>
  );
}

function Arabic() {
  const l = useLocale();
  return (
    <section className="mk-section" aria-labelledby="arabic-title">
      <div className="mk-container mk-split mk-split--reverse">
        <div className="mk-split__copy">
          <p className="mk-kicker">{tx(l, arabic.kicker)}</p>
          <h2 id="arabic-title" className="mk-display-2">
            {tx(l, arabic.title)}
          </h2>
          <p className="mk-lead">{tx(l, arabic.lead)}</p>
          <Checklist items={arabic.points.map((p) => tx(l, p))} />
        </div>
        <KnowledgeDemo />
      </div>
    </section>
  );
}

function Control() {
  const l = useLocale();
  const s = useStrings();
  return (
    <section className="mk-section mk-section--ink" aria-labelledby="control-title">
      <div className="mk-container">
        <SectionHead
          id="control-title"
          kicker={tx(l, control.kicker)}
          title={tx(l, control.title)}
          lead={tx(l, control.lead)}
        />
        <div className="mk-control-grid">
          {control.cards.map((c) => (
            <article key={c.claim} className="mk-control-grid__card">
              <h3 className="mk-title">{tx(l, c.title)}</h3>
              <p>{tx(l, c.body)}</p>
            </article>
          ))}
        </div>
        <p className="mk-more">
          <Button href={localePath(l, "/security/")} variant="secondary">
            {s.security.link}
          </Button>
        </p>
      </div>
    </section>
  );
}

function Agency() {
  const l = useLocale();
  return (
    <section className="mk-section" aria-labelledby="agency-title">
      <div className="mk-container">
        <div className="mk-agency">
          <div className="mk-split__copy">
            <p className="mk-kicker">{tx(l, agency.kicker)}</p>
            <h2 id="agency-title" className="mk-display-2">
              {tx(l, agency.title)}
            </h2>
            <p className="mk-lead">{tx(l, agency.lead)}</p>
          </div>
          <div className="mk-split__copy">
            <Checklist items={agency.points.map((p) => tx(l, p))} />
            <p>
              <Button href={localePath(l, "/pricing/")}>{tx(l, agency.cta)}</Button>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  const s = useStrings();
  const l = useLocale();
  const faqs = faqsFor(l);
  return (
    <>
      <VibeHero />
      <Steps />
      <Handoff />
      <Logos />
      <Arabic />
      <Control />
      <section className="mk-section mk-section--surface" aria-labelledby="solutions-title">
        <div className="mk-container">
          <SectionHead id="solutions-title" kicker={s.solutions.kicker} title={s.solutions.title} />
          <div className="mk-grid">
            {solutionsFor(l).map((x, i) => (
              <a
                key={x.slug}
                className="mk-card mk-card--link mk-card--photo"
                href={localePath(l, `/solutions/${x.slug}/`)}
              >
                <SolutionArt solution={x} index={i} />
                <span className="mk-icon-tile">
                  <Icon name={x.icon} />
                </span>
                <h3 className="mk-title">{x.name}</h3>
                <p className="mk-muted">{x.lead}</p>
                <span className="mk-link mk-small">{s.solutions.see}</span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <Agency />
      <section className="mk-section mk-section--tint" aria-labelledby="pricing-title">
        <div className="mk-container">
          <SectionHead
            id="pricing-title"
            kicker={s.pricing.kicker}
            title={s.pricing.title}
            lead={s.pricing.lead}
            center
          />
          <PricingPlans />
        </div>
      </section>
      <section className="mk-section mk-section--surface">
        <div className="mk-container">
          <FaqList
            faqs={[...faqs.general, ...faqs.pricing.slice(0, 2), ...faqs.pricing.slice(4, 5)]}
            title={s.faq.title}
            lead={s.faq.lead}
          />
        </div>
      </section>
      <CtaBand />
    </>
  );
}
