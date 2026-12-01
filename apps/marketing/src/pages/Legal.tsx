import { SectionHead } from "../components/Sections";
import { legalIsEffective, legalStatus, SUPPORT_EMAIL } from "../content/commercial";
import { legalDocs } from "../content/legal";
import { useStrings } from "../content/localized";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

/**
 * Says whether the policies bind. One component for both states on purpose: the page can never be
 * built without saying which it is, so the draft notice cannot be dropped by forgetting to render
 * it, and an effective date cannot be shown for text nobody has approved. `legalIsEffective()`
 * requires the operator's legal name, the owner's approval, a legal review and a date, so the
 * switch is a single owner action in `commercial.ts` and no page needs editing.
 */
/**
 * Tells an Arabic reader that the policy itself is in English. It has to be separate from
 * `PolicyStatus`: the Arabic draft notice used to carry this sentence, so the day the owner approves
 * the text the notice disappears and an Arabic reader would be left with English legal prose and no
 * explanation. Empty for English, so it renders nothing there.
 */
function LanguageNote() {
  const c = useT(pages).legal;
  if (c.englishOnly.length === 0) return null;
  return (
    <p className="mk-policy-language" role="note">
      {c.englishOnly}
    </p>
  );
}

function PolicyStatus() {
  const c = useT(pages).legal;
  if (legalIsEffective()) {
    return (
      <p className="mk-policy-effective">
        {c.effective} <time dateTime={legalStatus.effectiveFrom ?? undefined}>{legalStatus.effectiveFrom}</time>
      </p>
    );
  }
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
        <PolicyStatus />
        <LanguageNote />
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
        <PolicyStatus />
        <LanguageNote />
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
