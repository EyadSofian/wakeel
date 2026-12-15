import { ArrowRight, FileText } from "lucide-react";
import type { CSSProperties } from "react";
import { hero, type OrbitLogo, orbitInner, orbitOuter } from "../../content/hero";
import { ctasFor } from "../../content/nav";
import { useLocale } from "../../i18n";
import { Button } from "../Button";
import "./vibe-hero.css";

/** One ring of logos. Each sits at its own angle; the ring turns and each logo turns back upright. */
function Ring({ logos, ring }: { logos: readonly OrbitLogo[]; ring: "outer" | "inner" }) {
  return (
    <div className={`vh-ring vh-ring--${ring}`}>
      {logos.map((l, i) => (
        <span
          key={l.name}
          className="vh-ring__slot"
          // The angle is data, not an animation value: where on the circle this logo sits.
          style={{ "--vh-at": `${(360 / logos.length) * i}deg` } as CSSProperties}
        >
          <span className="vh-logo" title={l.name}>
            {l.logo ? (
              <img src={`/logos/${l.logo}.svg`} alt="" width={28} height={28} />
            ) : (
              <span className="vh-logo__letter">{l.name.charAt(0)}</span>
            )}
          </span>
        </span>
      ))}
    </div>
  );
}

function ChatCard() {
  const c = hero[useLocale()];
  return (
    <div className="vh-chat">
      <div className="vh-chat__head">
        <span className="vh-chat__avatar">
          <img src="/brand/wakeelk-mark.png" alt="" width={20} height={20} />
        </span>
        <span className="vh-chat__who">
          <span className="vh-chat__name">{c.chatTitle}</span>
          <span className="vh-chat__status">
            <span className="vh-chat__dot" />
            {c.chatStatus}
          </span>
        </span>
        <span className="vh-chat__example">{c.example}</span>
      </div>
      <ol className="vh-chat__thread">
        {c.bubbles.map((b, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed scripted conversation.
            key={i}
            className={`vh-msg vh-msg--${b.from}`}
            data-step={i}
          >
            <p dir={b.dir}>{b.text}</p>
            {b.source ? (
              <span className="vh-msg__source" dir={b.dir}>
                <FileText size={11} strokeWidth={2} aria-hidden="true" />
                {b.source}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * The home hero (owner, 2026-12-11; third pass after his review): the slogan, one sentence, the
 * calls to action, and the agent's conversation at the centre of two slow rings of the tools it
 * connects to. Solid surfaces and crisp lines only. The scene is one labelled example; the logos'
 * names are also listed in text under the calls to action.
 */
export function VibeHero() {
  const l = useLocale();
  const c = hero[l];
  const ctas = ctasFor(l);
  return (
    <section className="vh" aria-labelledby="hero-title">
      <div className="mk-container vh__copy">
        <p className="vh__badge">
          <span className="vh__badge-tag">{c.badgeTag}</span>
          {c.badge}
        </p>
        <h1 id="hero-title" className="vh__title">
          <span className="vh__line">{c.titleTop}</span> <span className="vh__line vh__accent">{c.titleAccent}</span>
        </h1>
        {l === "ar" ? (
          <p className="vh__slogan" dir="ltr" lang="en">
            Vibe your AI agent
          </p>
        ) : null}
        <p className="vh__lead">{c.lead}</p>
        <div className="vh__ctas">
          <Button
            href={ctas.primary.href}
            size="large"
            icon={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />}
          >
            {ctas.primary.label}
          </Button>
          <Button href={ctas.secondary.href} variant="secondary" size="large">
            {ctas.secondary.label}
          </Button>
        </div>
        <p className="vh__works">{c.worksWith}</p>
      </div>

      <div className="vh__stage" role="img" aria-label={c.sceneLabel}>
        <div className="vh__orbit" aria-hidden="true">
          <Ring logos={orbitInner} ring="outer" />
          <Ring logos={orbitOuter} ring="inner" />
          <span className="vh__disc" />
        </div>
        <div className="vh__center" aria-hidden="true">
          <ChatCard />
        </div>
      </div>
    </section>
  );
}
