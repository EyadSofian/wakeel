import { integration } from "../content/integrations";
import type { Solution } from "../content/solutions";
import { Icon } from "./Icon";
import { BrandLogo } from "./integrations/BrandLogo";
import "./solution-art.css";

const TONES = ["orange", "turquoise", "ink", "paper", "turquoise", "orange"] as const;

/**
 * Vector illustration for a use case (owner review: vectors, no photos of people). Built from the
 * brand palette: the use case's icon, an abstract conversation with no words, and the marks of the
 * systems it connects to. Decorative; the card's heading carries the meaning.
 */
export function SolutionArt({ solution, index }: { solution: Solution; index: number }) {
  const tone = TONES[index % TONES.length];
  return (
    <div className="mk-sart" data-tone={tone} aria-hidden="true">
      <svg
        className="mk-sart__grid"
        viewBox="0 0 300 200"
        preserveAspectRatio="none"
        focusable="false"
        aria-hidden="true"
      >
        <circle cx="250" cy="40" r="70" className="mk-sart__blob" />
        <circle cx="40" cy="190" r="48" className="mk-sart__blob" />
      </svg>
      <span className="mk-sart__icon">
        <Icon name={solution.icon} size={24} />
      </span>
      <span className="mk-sart__bubbles">
        <span className="mk-sart__bubble mk-sart__bubble--in">
          <i />
          <i />
        </span>
        <span className="mk-sart__bubble mk-sart__bubble--out">
          <i />
          <i />
          <i />
        </span>
      </span>
      <span className="mk-sart__logos">
        {solution.integrations.slice(0, 3).map((id) => (
          <BrandLogo key={id} integration={integration(id)} />
        ))}
      </span>
    </div>
  );
}
