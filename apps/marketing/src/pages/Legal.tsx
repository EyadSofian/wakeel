import { SectionHead } from "../components/Sections";
import { SUPPORT_EMAIL } from "../content/commercial";
import { legalDocs } from "../content/legal";
import { useStrings } from "../content/localized";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

function DraftNotice() {
  const c = useT(pages).legal;
  return (
    <div className="mk-notice" role="note">
      <p>
        <strong>{c.draft}</strong> {c.draftBody}{" "}
        <a className="mk-link" href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
          {SUPPORT_EMAIL}
        </a>
      </p>
    </div>
  );
}

export function LegalIndexPage() {
  const l = useLocale();
  const c = useT(pages).legal;
  const f = useStrings().footer.cols;
  const names: Record<string, string> = {
    terms: f.terms,
    privacy: f.privacy,
    refunds: f.refunds,
    "acceptable-use": f.aup,
    cookies: f.cookies,
  };
  return (
    <section className="mk-page-hero">
      <div className="mk-container mk-stack">
        <SectionHead level={1} kicker={c.kicker} title={c.title} lead={c.lead} />
        <DraftNotice />
        <ul className="mk-related">
          {legalDocs.map((d) => (
            <li key={d.slug}>
              <a href={localePath(l, `/legal/${d.slug}/`)}>
                <strong>{names[d.slug] ?? d.title}</strong>
                <span lang="en" dir="ltr">
                  {d.summary}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Policy drafts exist in English only; the Arabic site shows them in English, marked as such. */
export function LegalDocPage({ slug }: { slug: string }) {
  const l = useLocale();
  const s = useStrings();
  const d = legalDocs.find((x) => x.slug === slug);
  if (!d) return null;
  return (
    <section className="mk-page-hero">
      <div className="mk-container">
        <nav className="mk-breadcrumb" aria-label={s.common.breadcrumb}>
          <ol>
            <li>
              <a href={localePath(l, "/legal/")}>{s.footer.cols.legal}</a>
            </li>
            <li aria-current="page">{d.title}</li>
          </ol>
        </nav>
        <DraftNotice />
        <article className="mk-prose mk-section-tight-top" lang="en" dir="ltr">
          <h1 className="mk-display-2">{d.title}</h1>
          {d.sections.map((x) => (
            <section key={x.heading}>
              <h2>{x.heading}</h2>
              {x.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {x.list ? (
                <ul>
                  {x.list.map((li) => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </article>
      </div>
    </section>
  );
}
