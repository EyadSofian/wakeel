import { CtaBand, PageHero, PhotoFigure } from "../components/Sections";
import { SUPPORT_EMAIL } from "../content/commercial";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

export function AboutPage() {
  const l = useLocale();
  const c = useT(pages).about;
  return (
    <>
      <PageHero kicker={c.kicker} title={c.title} lead={c.lead} />
      <section className="mk-section mk-section--surface">
        <div className="mk-container mk-split">
          <div className="mk-prose">
            {c.sections.map(([h, body]) => (
              <section key={h}>
                <h2>{h}</h2>
                <p>{body}</p>
              </section>
            ))}
            <h2>{c.contact}</h2>
            <p>
              <a href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
                {SUPPORT_EMAIL}
              </a>{" "}
              · <a href={localePath(l, "/contact/")}>{c.contactLink}</a>
            </p>
          </div>
          <PhotoFigure id="concept-connect" />
        </div>
      </section>
      <CtaBand />
    </>
  );
}
