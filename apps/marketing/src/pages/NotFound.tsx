import { Button } from "../components/Button";
import { SectionHead } from "../components/Sections";
import { pages } from "../content/pages";
import { localePath, useLocale, useT } from "../i18n";

export function NotFoundPage() {
  const l = useLocale();
  const c = useT(pages).notFound;
  return (
    <section className="mk-page-hero">
      <div className="mk-container">
        <SectionHead level={1} title={c.title} lead={c.lead} />
        <Button href={localePath(l, "/")}>{c.home}</Button>
      </div>
    </section>
  );
}
