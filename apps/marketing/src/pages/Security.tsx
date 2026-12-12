import { Checklist, CtaBand, PageHero, PhotoFigure } from "../components/Sections";
import { SUPPORT_EMAIL } from "../content/commercial";
import { claimFor } from "../content/localized";
import { pages } from "../content/pages";
import { useLocale, useT } from "../i18n";

const DESIGNED = [
  "tenant-isolation",
  "members-roles",
  "managed-models",
  "trace-redaction",
  "signed-webhooks",
  "sandboxed-code",
  "versions",
] as const;

export function SecurityPage() {
  const l = useLocale();
  const c = useT(pages).security;
  return (
    <>
      <PageHero kicker={c.kicker} title={c.title} lead={c.lead} />
      <section className="mk-section--tight">
        <div className="mk-container">
          <PhotoFigure id="concept-security" priority className="mk-photo--wide" />
        </div>
      </section>
      <section className="mk-section mk-section--surface">
        <div className="mk-container mk-prose">
          <h2>{c.controls}</h2>
          <ul>
            {DESIGNED.map((id) => (
              <li key={id}>
                <strong>{claimFor(l, id).name}.</strong> {claimFor(l, id).wording}
              </li>
            ))}
            {c.extra.map(([a, b]) => (
              <li key={a}>
                <strong>{a}</strong> {b}
              </li>
            ))}
          </ul>
          <h2>{c.notYet}</h2>
          <ul>
            {c.notYetItems.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          <h2>{c.yours}</h2>
          <Checklist items={c.yoursItems} />
          <h2>{c.report}</h2>
          <p>
            {c.reportBody}{" "}
            <a href={`mailto:${SUPPORT_EMAIL}?subject=Security%20report`} dir="ltr">
              {SUPPORT_EMAIL}
            </a>
          </p>
        </div>
      </section>
      <CtaBand title={c.ctaTitle} lead={c.ctaLead} />
    </>
  );
}
