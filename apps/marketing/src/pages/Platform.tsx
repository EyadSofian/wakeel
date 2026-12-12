import { Icon } from "../components/Icon";
import { CtaBand, PageHero, ProductFigure, SectionHead } from "../components/Sections";
import { featuresFor, useStrings } from "../content/localized";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

const GROUPS = ["Build", "Know", "Connect", "Observe"] as const;
const TONES = ["mk-section--surface", "mk-section--tint", "", "mk-section--warm"] as const;

export function PlatformPage() {
  const l = useLocale();
  const c = useT(pages).platform;
  const s = useStrings();
  const features = featuresFor(l);
  return (
    <>
      <PageHero kicker={c.kicker} title={c.title} lead={c.lead} />
      <section className="mk-section--tight">
        <div className="mk-container">
          <ProductFigure id="build-graph" priority />
        </div>
      </section>
      {GROUPS.map((g, gi) => (
        <section key={g} className={`mk-section ${TONES[gi] ?? ""}`} aria-labelledby={`group-${g}`}>
          <div className="mk-container">
            <SectionHead id={`group-${g}`} kicker={s.nav.groups[g]} title={c.groupLead[g]} />
            <div className="mk-grid">
              {features
                .filter((f) => f.group === g)
                .map((f) => (
                  <a key={f.slug} href={localePath(l, `/platform/${f.slug}/`)} className="mk-card mk-card--link">
                    <span className="mk-icon-tile">
                      <Icon name={f.icon} />
                    </span>
                    <h3 className="mk-title">{f.name}</h3>
                    <p className="mk-muted">{f.lead}</p>
                    <span className="mk-link mk-small">{s.common.learnMore(f.name)}</span>
                  </a>
                ))}
            </div>
          </div>
        </section>
      ))}
      <CtaBand />
    </>
  );
}
