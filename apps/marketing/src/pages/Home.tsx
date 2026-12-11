import { Button } from "../components/Button";
import { VibeHero } from "../components/hero/VibeHero";
import {
  AutonomousNodePreview,
  ConnectFlow,
  HandoffTimeline,
  KnowledgeDemo,
  LeadFlow,
  StandardNodePreview,
} from "../components/home/Illustrations";
import { ProductTabs } from "../components/home/ProductTabs";
import { Icon } from "../components/Icon";
import { PricingBook } from "../components/pricing/PricingBook";
import { Checklist, CtaBand, FaqList, PhotoFigure, ProductFigure, SectionHead } from "../components/Sections";
import { SolutionArt } from "../components/SolutionArt";
import { integration, integrations, logoFor, SHOWCASE } from "../content/integrations";
import { claimFor, faqsFor, solutionsFor, useStrings } from "../content/localized";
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

function Build() {
  const s = useStrings();
  const l = useLocale();
  const b = s.build;
  return (
    <section className="mk-section" aria-labelledby="build-title">
      <div className="mk-container">
        <div className="mk-art">
          <SectionHead id="build-title" kicker={b.kicker} title={b.title} lead={b.lead} />
          <PhotoFigure id="concept-build" />
        </div>
        <div className="mk-build">
          <div className="mk-build__card">
            <div className="mk-build__canvas">
              <StandardNodePreview />
            </div>
            <div className="mk-build__copy">
              <h3 className="mk-display-3">{b.standard.title}</h3>
              <p className="mk-muted">{claimFor(l, "standard-node").wording}</p>
              <Checklist items={b.standard.uses} />
            </div>
          </div>
          <div className="mk-build__card">
            <div className="mk-build__canvas">
              <AutonomousNodePreview />
            </div>
            <div className="mk-build__copy">
              <h3 className="mk-display-3">{b.autonomous.title}</h3>
              <p className="mk-muted">{claimFor(l, "autonomous-node").wording}</p>
              <Checklist items={b.autonomous.uses} />
            </div>
          </div>
        </div>
        <div className="mk-split mk-section-tight-top">
          <div className="mk-split__copy">
            <h3 className="mk-display-3">{b.controlTitle}</h3>
            <p className="mk-muted">{b.controlBody}</p>
            <p>
              <a className="mk-link" href={localePath(l, "/platform/autonomous-engine/")}>
                {b.controlLink}
              </a>
            </p>
          </div>
          <ProductFigure id="agent" />
        </div>
      </div>
    </section>
  );
}

const CONTROLS = [
  "tenant-isolation",
  "members-roles",
  "signed-webhooks",
  "sandboxed-code",
  "trace-redaction",
  "byok",
] as const;

export function HomePage() {
  const s = useStrings();
  const l = useLocale();
  const faqs = faqsFor(l);
  const p = (path: string) => localePath(l, path);
  return (
    <>
      <VibeHero />
      <Logos />

      <section className="mk-section mk-section--ink" aria-labelledby="overview-title">
        <div className="mk-container">
          <SectionHead
            id="overview-title"
            kicker={s.overview.kicker}
            title={s.overview.title}
            lead={s.overview.lead}
            center
          />
          <ProductTabs />
        </div>
      </section>

      <Build />

      <section className="mk-section mk-section--tint" aria-labelledby="knowledge-title">
        <div className="mk-container">
          <div className="mk-art">
            <SectionHead
              id="knowledge-title"
              kicker={s.knowledge.kicker}
              title={s.knowledge.title}
              lead={claimFor(l, "knowledge-bases").wording}
            />
            <PhotoFigure id="concept-knowledge" />
          </div>
          <div className="mk-split">
            <div className="mk-split__copy">
              <Checklist
                items={[
                  s.knowledge.sources,
                  s.knowledge.search,
                  claimFor(l, "arabic-retrieval").wording,
                  claimFor(l, "tables").wording,
                ]}
              />
              <p>
                <a className="mk-link" href={p("/platform/knowledge-bases/")}>
                  {s.knowledge.link}
                </a>
              </p>
            </div>
            <KnowledgeDemo />
          </div>
        </div>
      </section>

      <section className="mk-section" aria-labelledby="connect-title">
        <div className="mk-container mk-stack">
          <div className="mk-art">
            <SectionHead id="connect-title" kicker={s.connect.kicker} title={s.connect.title} lead={s.connect.lead} />
            <PhotoFigure id="concept-connect" />
          </div>
          <ConnectFlow />
          <div className="mk-split">
            <div className="mk-split__copy">
              <h3 className="mk-display-3">{s.connect.exampleTitle}</h3>
              <p className="mk-muted">{s.connect.exampleBody}</p>
              <p className="mk-hero__ctas">
                <a className="mk-link" href={p("/platform/bridge-api/")}>
                  {s.connect.bridgeLink}
                </a>
                <a className="mk-link" href={p("/integrations/")}>
                  {s.connect.integrationsLink}
                </a>
              </p>
            </div>
            <LeadFlow />
          </div>
        </div>
      </section>

      <section className="mk-section mk-section--ink" aria-labelledby="handoff-title">
        <div className="mk-container">
          <div className="mk-art">
            <SectionHead id="handoff-title" kicker={s.handoff.kicker} title={s.handoff.title} lead={s.handoff.lead} />
            <PhotoFigure id="concept-handoff" />
          </div>
          <HandoffTimeline />
        </div>
      </section>

      <section className="mk-section mk-section--warm" aria-labelledby="arabic-title">
        <div className="mk-container mk-split mk-split--reverse">
          <div className="mk-split__copy">
            <p className="mk-kicker">{s.languages.kicker}</p>
            <h2 id="arabic-title" className="mk-display-2">
              {s.languages.title}
            </h2>
            <p className="mk-lead">{s.languages.lead}</p>
            <Checklist
              items={[
                s.languages.points[0] ?? "",
                claimFor(l, "arabic-retrieval").wording,
                s.languages.points[1] ?? "",
              ]}
            />
          </div>
          {l === "ar" ? <ProductFigure id="rtl" /> : <PhotoFigure id="concept-languages" />}
        </div>
      </section>

      <section className="mk-section" aria-labelledby="observe-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <p className="mk-kicker">{s.observe.kicker}</p>
            <h2 id="observe-title" className="mk-display-2">
              {s.observe.title}
            </h2>
            <p className="mk-lead">{claimFor(l, "traces").wording}</p>
            <Checklist
              items={[claimFor(l, "evaluations").wording, claimFor(l, "usage-metering").wording, s.observe.replay]}
            />
            <p className="mk-muted mk-small">{s.observe.note}</p>
          </div>
          <ProductFigure id="trace" />
        </div>
      </section>

      <section className="mk-section mk-section--surface" aria-labelledby="solutions-title">
        <div className="mk-container">
          <SectionHead id="solutions-title" kicker={s.solutions.kicker} title={s.solutions.title} />
          <div className="mk-grid">
            {solutionsFor(l).map((x, i) => (
              <a key={x.slug} className="mk-card mk-card--link mk-card--photo" href={p(`/solutions/${x.slug}/`)}>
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

      <section className="mk-section mk-section--ink" aria-labelledby="security-title">
        <div className="mk-container">
          <div className="mk-art">
            <SectionHead
              id="security-title"
              kicker={s.security.kicker}
              title={s.security.title}
              lead={s.security.lead}
            />
            <PhotoFigure id="concept-security" />
          </div>
          <div className="mk-controls">
            {CONTROLS.map((id) => (
              <div key={id} className="mk-card">
                <h3 className="mk-title">{claimFor(l, id).name}</h3>
                <p>{claimFor(l, id).wording}</p>
              </div>
            ))}
          </div>
          <p className="mk-more">
            <Button href={p("/security/")} variant="secondary">
              {s.security.link}
            </Button>
          </p>
        </div>
      </section>

      <section className="mk-section mk-section--tint" aria-labelledby="pricing-title">
        <div className="mk-container">
          <SectionHead
            id="pricing-title"
            kicker={s.pricing.kicker}
            title={s.pricing.title}
            lead={s.pricing.lead}
            center
          />
          <PricingBook />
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
