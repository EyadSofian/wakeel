import { Icon } from "../components/Icon";
import { BrandLogo } from "../components/integrations/BrandLogo";
import { Checklist, CtaBand, FaqList, Illustrative, PageHero, StatusBadge } from "../components/Sections";
import { SolutionArt } from "../components/SolutionArt";
import { integration, integrationHref } from "../content/integrations";
import { integrationFor, solutionsFor, useStrings } from "../content/localized";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

export function SolutionsPage() {
  const l = useLocale();
  const s = useStrings();
  const c = useT(pages).solutions;
  return (
    <>
      <PageHero kicker={c.kicker} title={c.title} lead={c.lead} />
      <section className="mk-section mk-section--surface">
        <div className="mk-container">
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
                <h2 className="mk-title">{x.name}</h2>
                <p className="mk-muted">{x.lead}</p>
                <span className="mk-link mk-small">{s.solutions.see}</span>
              </a>
            ))}
          </div>
        </div>
      </section>
      <CtaBand />
    </>
  );
}

export function SolutionDetail({ slug }: { slug: string }) {
  const l = useLocale();
  const s = useStrings();
  const x = solutionsFor(l).find((y) => y.slug === slug);
  if (!x) return null;
  return (
    <>
      <nav className="mk-container mk-breadcrumb" aria-label={s.common.breadcrumb}>
        <ol>
          <li>
            <a href={localePath(l, "/solutions/")}>{s.nav.solutions}</a>
          </li>
          <li aria-current="page">{x.name}</li>
        </ol>
      </nav>
      <PageHero kicker={x.name} title={x.title} lead={x.lead} />
      <section className="mk-section--tight">
        <div className="mk-container">
          <SolutionArtWide slug={x.slug} />
        </div>
      </section>
      <section className="mk-section mk-section--tint" aria-labelledby="problem-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="problem-title" className="mk-display-2">
              {s.common.problem}
            </h2>
            <Checklist items={x.problem} negative />
          </div>
          <div className="mk-panel">
            <div className="mk-panel__head">
              <h2 className="mk-title">{s.common.couldHandle}</h2>
              <Illustrative />
            </div>
            <ol className="mk-steps">
              {x.workflow.map((w) => (
                <li key={w.step}>
                  <div>
                    <h3>
                      {w.step}{" "}
                      <span className="mk-badge" data-tone={w.kind === "handoff" ? "planned" : "build"}>
                        {s.common.kinds[w.kind]}
                      </span>
                    </h3>
                    <p>{w.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
      <section className="mk-section" aria-labelledby="systems-title">
        <div className="mk-container mk-stack">
          <div>
            <h2 id="systems-title" className="mk-display-3">
              {s.common.systems}
            </h2>
            <ul className="mk-related mk-section-tight-top">
              {x.integrations.map((id) => {
                const i = integration(id);
                return (
                  <li key={id}>
                    <a href={localePath(l, integrationHref(i))}>
                      <BrandLogo integration={i} />
                      <strong>{i.name}</strong>
                      <span>{integrationFor(l, i).summary}</span>
                      <StatusBadge status={i.status} />
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="mk-split">
            <div className="mk-split__copy">
              <h2 className="mk-display-3">{s.common.takesOver}</h2>
              <p className="mk-muted">{x.escalation}</p>
            </div>
            <div className="mk-split__copy">
              <h2 className="mk-display-3">{s.common.limits}</h2>
              <Checklist items={x.limits} negative />
            </div>
          </div>
          <FaqList faqs={x.faqs} title={s.faq.questions} />
        </div>
      </section>
      <CtaBand />
    </>
  );
}

function SolutionArtWide({ slug }: { slug: string }) {
  const l = useLocale();
  const all = solutionsFor(l);
  const i = all.findIndex((x) => x.slug === slug);
  const x = all[i];
  if (!x) return null;
  return (
    <div className="mk-sart-wide">
      <SolutionArt solution={x} index={i} />
    </div>
  );
}
