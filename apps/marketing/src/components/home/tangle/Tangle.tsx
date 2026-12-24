import { Globe } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { homeScenes } from "../../../content/home-scenes";
import { integration, logoFor } from "../../../content/integrations";
import { dirOf, useLocale } from "../../../i18n";
import { drawTangle } from "./draw";
import "./tangle.css";

/**
 * The problem, as a picture: one rope tied into three knots, one for the channels, one for the systems, one
 * for the customer who waits. The scroll position pulls the rope through; every word is real text.
 */
export function Tangle() {
  const l = useLocale();
  const c = homeScenes[l].tangle;
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [channels, systems, questions] = c.knots;

  useEffect(() => {
    if (!stage.current || !canvas.current) return;
    return drawTangle(stage.current, canvas.current, dirOf(l) === "rtl");
  }, [l]);

  const knot = (x: { title: string; body: string }, tags: ReactNode[], kind: string) => (
    <li key={x.title} className="tg__item">
      <div className="tg__knot" data-kind={kind}>
        {tags.map((tag, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list, never reordered
          <span key={i} className="tg__tag" data-at={i}>
            <span>{tag}</span>
          </span>
        ))}
      </div>
      <svg className="tg__lead mk-flip-rtl" viewBox="0 0 120 120" aria-hidden="true">
        <path d="M119 0V56L1 120" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="tg__text">
        <h3 className="mk-title">{x.title}</h3>
        <p className="mk-muted">{x.body}</p>
      </div>
    </li>
  );

  return (
    <section className="mk-section tg" aria-labelledby="tangle-title">
      <div className="mk-container">
        <div className="mk-headline">
          <h2 id="tangle-title" className="mk-display-hero">
            {c.title}
          </h2>
          <p className="mk-lead mk-muted">{c.lead}</p>
        </div>
        <div ref={stage} className="tg__stage" data-reveal-skip="">
          <canvas ref={canvas} className="tg__rope" />
          <ul className="tg__list">
            {knot(
              channels,
              channels.channels.map((id) =>
                id === "web" ? (
                  <Globe key={id} aria-hidden="true" />
                ) : (
                  <img key={id} src={`/logos/${id}.svg`} alt="" width={36} height={36} />
                ),
              ),
              "tile",
            )}
            {knot(
              systems,
              systems.systems.map((id) => (
                <img key={id} src={logoFor(integration(id)) ?? undefined} alt="" width={34} height={34} />
              )),
              "disc",
            )}
            {knot(questions, [...questions.questions], "say")}
          </ul>
        </div>
      </div>
    </section>
  );
}
