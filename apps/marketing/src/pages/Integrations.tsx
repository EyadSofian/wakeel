import { Directory } from "../components/integrations/Directory";
import { CtaBand, PageHero, StatusBadge } from "../components/Sections";
import { type IntegrationCategory, type IntegrationStatus, REVIEWED } from "../content/integrations";
import { statusHelp } from "../content/localized";
import { pages } from "../content/pages";
import { useLocale, useT } from "../i18n";

const VIEWS: Record<"all" | "channels" | "models", IntegrationCategory | undefined> = {
  all: undefined,
  channels: "Channels",
  models: "Model providers",
};

const LEGEND: readonly IntegrationStatus[] = ["ready", "api", "on-request"];

export function IntegrationsPage({ view }: { view: keyof typeof VIEWS }) {
  const l = useLocale();
  const c = useT(pages).integrations;
  const [kicker = "", title = "", lead = ""] = c[view];
  return (
    <>
      <PageHero kicker={kicker} title={title} lead={lead} />
      <section className="mk-section--tight">
        <div className="mk-container">
          <dl className="mk-status-legend">
            {LEGEND.map((x) => (
              <div key={x}>
                <dt>
                  <StatusBadge status={x} />
                </dt>
                <dd className="mk-small mk-muted">{statusHelp(l, x)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section className="mk-section mk-section--surface">
        <div className="mk-container mk-stack">
          <Directory category={VIEWS[view]} />
          <p className="mk-small mk-muted">{c.reviewed(REVIEWED)}</p>
        </div>
      </section>
      <CtaBand title={c.ctaTitle} lead={c.ctaLead} />
    </>
  );
}
