import {
  Checklist,
  CtaBand,
  FaqList,
  Illustrative,
  PageHero,
  PhotoFigure,
  ProductFigure,
} from "../components/Sections";
import { featuresFor, useStrings } from "../content/localized";
import { localePath, useLocale } from "../i18n";

/** Concept art per feature, where one fits. */
const ART: Record<string, string> = {
  studio: "concept-build",
  "knowledge-bases": "concept-knowledge",
  "bridge-api": "concept-connect",
  "human-handoff": "concept-handoff",
  traces: "concept-observe",
};

export function FeaturePage({ slug }: { slug: string }) {
  const l = useLocale();
  const s = useStrings();
  const features = featuresFor(l);
  const f = features.find((x) => x.slug === slug);
  if (!f) return null;
  const related = f.related.map((r) => features.find((x) => x.slug === r)).filter((x) => x !== undefined);
  const art = ART[f.slug];
  return (
    <>
      <nav className="mk-container mk-breadcrumb" aria-label={s.common.breadcrumb}>
        <ol>
          <li>
            <a href={localePath(l, "/platform/")}>{s.nav.platform}</a>
          </li>
          <li aria-current="page">{f.name}</li>
        </ol>
      </nav>
      <PageHero kicker={f.name} title={f.title} lead={f.lead} />
      {f.shot ? (
        <section className="mk-section--tight">
          <div className="mk-container">
            <ProductFigure id={f.shot} priority />
          </div>
        </section>
      ) : null}
      <section className="mk-section" aria-labelledby="how-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="how-title" className="mk-display-2">
              {s.common.howItWorks}
            </h2>
            {art ? <PhotoFigure id={art} /> : null}
          </div>
          <ol className="mk-steps">
            {f.steps.map((x) => (
              <li key={x.title}>
                <div>
                  <h3>{x.title}</h3>
                  <p>{x.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="mk-section mk-section--tint" aria-labelledby="example-title">
        <div className="mk-container mk-split">
          <div className="mk-panel">
            <div className="mk-panel__head">
              <h2 id="example-title" className="mk-title">
                {f.example.title}
              </h2>
              <Illustrative />
            </div>
            <ol className="mk-steps">
              {f.example.steps.map((x) => (
                <li key={x}>
                  <p>{x}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className="mk-split__copy">
            <h2 className="mk-display-3">{s.common.limits}</h2>
            <Checklist items={f.limits} negative />
          </div>
        </div>
      </section>
      <section className="mk-section">
        <div className="mk-container mk-stack">
          <FaqList faqs={f.faqs} title={s.faq.questions} />
          {related.length > 0 ? (
            <div>
              <h2 className="mk-display-3">{s.common.related}</h2>
              <div className="mk-related mk-section-tight-top">
                {related.map((r) => (
                  <a key={r.slug} href={localePath(l, `/platform/${r.slug}/`)}>
                    <strong>{r.name}</strong>
                    <span>{r.blurb}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>
      <CtaBand />
    </>
  );
}
