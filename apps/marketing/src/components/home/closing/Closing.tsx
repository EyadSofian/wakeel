import { ArrowRight, Globe } from "lucide-react";
import { homeScenes } from "../../../content/home-scenes";
import { useStrings } from "../../../content/localized";
import { ctasFor } from "../../../content/nav";
import { localePath, useLocale } from "../../../i18n";
import { Button } from "../../Button";
import "./closing.css";

/** The last word: one solid panel, the two next steps, and a link turning into an agent. */
export function Closing() {
  const l = useLocale();
  const s = useStrings();
  const c = homeScenes[l].closing;
  const ctas = ctasFor(l);
  return (
    <section className="cl" aria-labelledby="closing-title">
      <div className="cl__copy">
        <h2 id="closing-title" className="mk-display-hero">
          {c.title}
        </h2>
        <p className="mk-lead">{c.lead}</p>
        <div className="cl__actions">
          <Button
            href={ctas.primary.href}
            variant="ink"
            size="large"
            icon={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />}
          >
            {ctas.primary.label}
          </Button>
          <Button href={localePath(l, "/pricing/")} variant="secondary" size="large">
            {s.ctas.pricing}
          </Button>
        </div>
      </div>
      <div className="cl__demo" aria-hidden="true">
        <p className="cl__link">
          <Globe size={20} />
          <span dir="ltr">{c.demo.url}</span>
          <b>{c.demo.build}</b>
        </p>
        <p className="cl__say">{c.demo.hello}</p>
        <p className="cl__say" data-from="customer">
          {c.demo.ask}
        </p>
        <p className="cl__say">{c.demo.answer}</p>
      </div>
    </section>
  );
}
