import { ArrowUpRight } from "lucide-react";
import { BrandLogo } from "../components/integrations/BrandLogo";
import { Checklist, CtaBand, PageHero, StatusBadge } from "../components/Sections";
import { integration, integrationHref, REVIEWED } from "../content/integrations";
import { categoryLabel, integrationFor, statusHelp, useStrings } from "../content/localized";
import { localePath, useLocale } from "../i18n";

export function IntegrationPage({ id }: { id: string }) {
  const l = useLocale();
  const s = useStrings();
  const i = integration(id);
  const t = integrationFor(l, i);
  const d = t.detail;
  if (!d) return null;
  const related = (i.related ?? []).map(integration);
  return (
    <>
      <nav className="mk-container mk-breadcrumb" aria-label={s.common.breadcrumb}>
        <ol>
          <li>
            <a href={localePath(l, "/integrations/")}>{s.nav.integrations}</a>
          </li>
          <li aria-current="page">{i.name}</li>
        </ol>
      </nav>
      <PageHero
        kicker={categoryLabel(l, i.category)}
        title={l === "ar" ? `${i.name} ووكيلك` : `${i.name} and Wakeelk`}
        lead={t.summary}
      />
      <section className="mk-section--tight">
        <div className="mk-container">
          <div className="mk-panel">
            <div className="mk-meta-row">
              <BrandLogo integration={i} size="lg" />
              <StatusBadge status={i.status} />
              <span className="mk-small mk-muted">{statusHelp(l, i.status)}</span>
            </div>
            <p>
              <strong>{s.common.howConnects}:</strong> {t.method}
            </p>
            <p className="mk-small mk-muted">
              {s.common.reviewed(REVIEWED)}{" "}
              <a className="mk-link" href={i.url} rel="noopener noreferrer" target="_blank">
                {s.common.website(i.name)}
                <ArrowUpRight size={14} strokeWidth={1.75} aria-hidden="true" className="mk-inline-icon" />
                <span className="mk-sr-only">{s.common.newTab}</span>
              </a>
            </p>
          </div>
        </div>
      </section>
      <section className="mk-section" aria-labelledby="setup-title">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 id="setup-title" className="mk-display-2">
              {s.common.howItWorks}
            </h2>
            <p className="mk-muted">{s.common.architecture}</p>
          </div>
          <ol className="mk-steps">
            {d.howItWorks.map((x) => (
              <li key={x}>
                <p>{x}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <section className="mk-section mk-section--tint">
        <div className="mk-container mk-split">
          <div className="mk-split__copy">
            <h2 className="mk-display-3">{s.common.youNeed}</h2>
            <Checklist items={d.prerequisites} />
          </div>
          <div className="mk-split__copy">
            <h2 className="mk-display-3">{s.common.limits}</h2>
            <Checklist items={d.limits} negative />
          </div>
        </div>
      </section>
      {related.length > 0 ? (
        <section className="mk-section">
          <div className="mk-container">
            <h2 className="mk-display-3">{s.common.related}</h2>
            <ul className="mk-related mk-section-tight-top">
              {related.map((r) => (
                <li key={r.id}>
                  <a href={localePath(l, integrationHref(r))}>
                    <BrandLogo integration={r} />
                    <strong>{r.name}</strong>
                    <span>{integrationFor(l, r).summary}</span>
                    <StatusBadge status={r.status} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}
      <CtaBand title={s.common.planning} lead={s.common.planningLead} />
    </>
  );
}
