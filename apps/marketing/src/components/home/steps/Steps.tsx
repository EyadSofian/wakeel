import { steps, tx } from "../../../content/home";
import { useLocale } from "../../../i18n";
import { ProductFigure } from "../../Sections";
import "./steps.css";

/** From a link to a live agent: three real Studio screens, each beside the one thing it does. */
export function Steps() {
  const l = useLocale();
  return (
    <section className="mk-section" aria-labelledby="steps-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="steps-title" className="mk-display-1">
            {tx(l, steps.title)}
          </h2>
          <p className="mk-lead mk-muted">{tx(l, steps.lead)}</p>
        </div>
        <ol className="sp">
          {steps.items.map((step) => (
            <li key={step.shot} className="sp__item">
              <div className="sp__copy">
                <h3 className="mk-display-2">{tx(l, step.title)}</h3>
                <p className="mk-lead mk-muted">{tx(l, step.body)}</p>
              </div>
              <ProductFigure id={step.shot} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
