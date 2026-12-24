import { ArrowRight, ChevronRight } from "lucide-react";
import { homeFilm } from "../../../content/home-film";
import { homeHero, STRIP } from "../../../content/home-hero";
import { integration, logoFor } from "../../../content/integrations";
import { ctasFor } from "../../../content/nav";
import { localePath, useLocale } from "../../../i18n";
import { Button } from "../../Button";
import { HeroFilm } from "../film/HeroFilm";
import "./live-hero.css";

/** The tools it works with, as one drifting line. The names are in text for readers and search. */
function LogoStrip() {
  const channels = homeFilm[useLocale()].ready.channels;
  const items = STRIP.map((id) => integration(id));
  const group = (copy: boolean) => (
    <ul className="lh-strip__group" aria-hidden={copy || undefined}>
      {items.map((x) => (
        <li key={x.id} className="lh-strip__item">
          <img src={logoFor(x) ?? undefined} alt="" width={26} height={26} loading="lazy" />
          <bdi>{channels.find((ch) => ch.id === x.id)?.name ?? x.name}</bdi>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="lh-strip mk-container" dir="ltr">
      <div className="lh-strip__track">
        {group(false)}
        {group(true)}
      </div>
    </div>
  );
}

export function LiveHero() {
  const l = useLocale();
  const c = homeHero[l];
  const ctas = ctasFor(l);
  return (
    <section className="lh" aria-labelledby="hero-title">
      <div className="mk-container lh__copy">
        <div className="lh__say">
          <a className="lh__pill" href={localePath(l, "/platform/")}>
            <img src="/brand/wakeelk-mark.png" alt="" width={27} height={16} />
            {c.pill}
            <ChevronRight size={16} aria-hidden="true" className="mk-flip-rtl" />
          </a>
          <h1 id="hero-title" className="mk-display-hero">
            <span>{c.title[0]}</span> <span>{c.title[1]}</span>
          </h1>
        </div>
        <div className="lh__more">
          <p className="lh__lead">{c.lead}</p>
          <div className="lh__ctas">
            <Button
              href={ctas.primary.href}
              variant="ink"
              size="large"
              icon={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />}
            >
              {ctas.primary.label}
            </Button>
            <Button href={ctas.secondary.href} variant="quiet" size="large">
              {ctas.secondary.label}
            </Button>
          </div>
          <p className="mk-small mk-muted">{c.note}</p>
        </div>
      </div>
      <div className="lh__film">
        <HeroFilm />
      </div>
      <LogoStrip />
    </section>
  );
}
