import { type KeyboardEvent, useId, useRef, useState } from "react";
import { homeScenes } from "../../../content/home-scenes";
import { integration, logoFor } from "../../../content/integrations";
import { solutionsFor, useStrings } from "../../../content/localized";
import { dirOf, localePath, useLocale } from "../../../i18n";
import { Button } from "../../Button";
import { Icon } from "../../Icon";
import { BrandLogo } from "../../integrations/BrandLogo";
import "./solution-tabs.css";

/** One tab per use case: what the customer does, what the agent does, and where a person steps in. */
export function SolutionTabs() {
  const l = useLocale();
  const s = useStrings();
  const c = homeScenes[l].solutions;
  const items = solutionsFor(l);
  const [at, setAt] = useState(0);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent) => {
    const forward = dirOf(l) === "rtl" ? "ArrowLeft" : "ArrowRight";
    const back = dirOf(l) === "rtl" ? "ArrowRight" : "ArrowLeft";
    const last = items.length - 1;
    const to = e.key === forward ? (at === last ? 0 : at + 1) : e.key === back ? (at === 0 ? last : at - 1) : undefined;
    const next = e.key === "Home" ? 0 : e.key === "End" ? last : to;
    if (next === undefined) return;
    e.preventDefault();
    setAt(next);
    tabs.current[next]?.focus();
  };
  return (
    <section className="mk-section st" aria-labelledby="solutions-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="solutions-title" className="mk-display-1">
            {c.title}
          </h2>
        </div>
        <div className="st__tabs" role="tablist" aria-labelledby="solutions-title">
          {items.map((x, i) => (
            <button
              key={x.slug}
              ref={(n) => {
                tabs.current[i] = n;
              }}
              type="button"
              role="tab"
              id={`${id}-t${i}`}
              aria-controls={`${id}-p${i}`}
              aria-selected={i === at}
              tabIndex={i === at ? 0 : -1}
              onClick={() => setAt(i)}
              onKeyDown={move}
            >
              <Icon name={x.icon} />
              {x.name}
            </button>
          ))}
        </div>
        {/* Every panel is in the page, so each use case is readable without JavaScript and by search. */}
        {items.map((x, i) => (
          <div
            key={x.slug}
            className="st__panel"
            role="tabpanel"
            id={`${id}-p${i}`}
            aria-labelledby={`${id}-t${i}`}
            hidden={i !== at}
          >
            <div className="st__copy">
              <h3 className="mk-display-2">{x.title}</h3>
              <p className="mk-lead">{x.lead}</p>
              <span className="st__logos">
                {x.integrations
                  .map((n) => integration(n))
                  .filter((n) => logoFor(n))
                  .map((n) => (
                    <BrandLogo key={n.id} integration={n} size="lg" />
                  ))}
              </span>
              <p>
                <Button href={localePath(l, `/solutions/${x.slug}/`)} variant="ink">
                  {s.solutions.see}
                </Button>
              </p>
            </div>
            <div className="st__flow">
              <p className="mk-small">{c.example}</p>
              <ol>
                {x.workflow.map((w) => (
                  <li key={w.step} data-kind={w.kind}>
                    <span className="st__kind">{c.kinds[w.kind]}</span>
                    <span className="st__step">{w.step}</span>
                    <span className="st__detail">{w.detail}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
