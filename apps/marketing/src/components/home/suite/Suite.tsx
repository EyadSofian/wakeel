import { Check } from "lucide-react";
import { homeScenes } from "../../../content/home-scenes";
import { useLocale } from "../../../i18n";
import "./suite.css";

/**
 * The product as one place: inbox, deals and web chat, each a real Studio screen with sample data in
 * the page's own language (apps/studio/tests/marketing-shots.spec.ts). The panels are sticky, so each
 * one slides over the last as the page scrolls.
 */
export function Suite() {
  const l = useLocale();
  const c = homeScenes[l].suite;
  return (
    <section className="mk-section su" aria-labelledby="suite-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="suite-title" className="mk-display-1">
            {c.title}
          </h2>
          <p className="mk-lead mk-muted">{c.lead}</p>
        </div>
        <div className="su__stack" data-reveal-skip="">
          {c.panels.map((p) => (
            <article key={p.id} className="su__panel" data-panel={p.id}>
              <div className="su__copy">
                <h3 className="mk-display-2">{p.title}</h3>
                <p className="mk-lead">{p.body}</p>
                <ul className="su__points">
                  {p.points.map((x) => (
                    <li key={x}>
                      <Check size={20} strokeWidth={2.5} aria-hidden="true" />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
              <img
                className="su__shot"
                src={`/product/${p.id}-${l}.webp`}
                alt={p.alt}
                width={1660}
                height={1116}
                loading="lazy"
                decoding="async"
              />
            </article>
          ))}
        </div>
        <p className="mk-small su__sample">{c.sample}</p>
      </div>
    </section>
  );
}
