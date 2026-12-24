import { agency, tx } from "../../../content/home";
import { localePath, useLocale } from "../../../i18n";
import { Button } from "../../Button";
import { Checklist } from "../../Sections";
import "./agency.css";

/** For people who build agents for other companies: the one plan made for them. */
export function Agency() {
  const l = useLocale();
  return (
    <section className="mk-section" aria-labelledby="agency-title">
      <div className="mk-container">
        <div className="ag">
          <div className="ag__copy">
            <h2 id="agency-title" className="mk-display-2">
              {tx(l, agency.title)}
            </h2>
            <p className="mk-lead mk-muted">{tx(l, agency.lead)}</p>
          </div>
          <div className="ag__copy">
            <Checklist items={agency.points.map((p) => tx(l, p))} />
            <p>
              <Button href={localePath(l, "/pricing/")} variant="ink">
                {tx(l, agency.cta)}
              </Button>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
