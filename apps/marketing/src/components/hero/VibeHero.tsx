import { ArrowRight, BookOpenText, Check, FileText, Globe, SendHorizontal, ShieldCheck, Wrench } from "lucide-react";
import { hero, heroWorksWith } from "../../content/hero";
import { ctasFor } from "../../content/nav";
import { useLocale } from "../../i18n";
import { Button } from "../Button";
import "./vibe-hero.css";

/** A logo from /logos, decorative: the name always sits next to it in text. */
const logo = (id: string) => `/logos/${id}.svg`;

/** Arabic and English in one switch: the knob moves between the two, the way the agent does. */
function LanguageSwitch() {
  return (
    <span className="vh-switch" aria-hidden="true">
      <span className="vh-switch__label">ع</span>
      <span className="vh-switch__label">EN</span>
      <span className="vh-switch__knob" />
    </span>
  );
}

/** The product window: Wakeelk's test chat with the agent's knowledge and tools beside it. */
function ProductWindow() {
  const c = hero[useLocale()];
  return (
    <div className="vh-app">
      <div className="vh-app__bar">
        <img src="/brand/wakeelk-mark.png" alt="" width={22} height={22} />
        <span className="vh-app__title">{c.chatTitle}</span>
        <span className="vh-app__tabs">
          {c.tabs.map((t, i) => (
            <span key={t} className={i === 1 ? "vh-app__tab vh-app__tab--on" : "vh-app__tab"}>
              {t}
            </span>
          ))}
        </span>
        <span className="vh-app__example">{c.example}</span>
      </div>
      <div className="vh-app__body">
        <section className="vh-pane vh-pane--knowledge">
          <p className="vh-pane__title">
            <BookOpenText size={14} strokeWidth={2} aria-hidden="true" />
            {c.knowledge.title}
          </p>
          <ul className="vh-list">
            {c.knowledge.rows.map((r) => (
              <li key={r.name} className={r.working ? "vh-item vh-item--working" : "vh-item"}>
                <span className="vh-item__icon">
                  {r.working ? (
                    <Globe size={14} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <FileText size={14} strokeWidth={2} aria-hidden="true" />
                  )}
                </span>
                <span className="vh-item__text">
                  <bdi dir="auto">{r.name}</bdi>
                  <span className={r.working ? "vh-item__meta vh-item__meta--working" : "vh-item__meta"}>
                    {r.working ? null : <Check size={11} strokeWidth={2.5} aria-hidden="true" />}
                    {r.state}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="vh-pane vh-pane--chat">
          <ol className="vh-thread">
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
          <div className="vh-composer">
            <span>{c.composer}</span>
            <SendHorizontal size={16} strokeWidth={1.75} aria-hidden="true" className="mk-flip-rtl" />
          </div>
        </section>

        <section className="vh-pane vh-pane--tools">
          <p className="vh-pane__title">
            <Wrench size={14} strokeWidth={2} aria-hidden="true" />
            {c.tools.title}
          </p>
          <ul className="vh-list">
            {c.tools.rows.map((r) => (
              <li key={r.name} className="vh-item">
                <span className="vh-item__icon vh-item__icon--logo">
                  <img src={logo(r.logo)} alt="" width={16} height={16} />
                </span>
                <span className="vh-item__text">
                  {r.name}
                  <span className="vh-item__meta">
                    {r.approval ? (
                      <>
                        <ShieldCheck size={11} strokeWidth={2} aria-hidden="true" />
                        {r.approval}
                      </>
                    ) : (
                      r.via
                    )}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

/**
 * The home hero (owner, 2026-12-11; reworked the same night after "it looks AI-made"): one
 * statement, the calls to action, the tools it works with, and the real product directly beneath,
 * the way product-led SaaS heroes show the interface instead of decoration. Solid surfaces and
 * crisp borders only; the scene is labelled as an example and read out as one sentence.
 */
export function VibeHero() {
  const l = useLocale();
  const c = hero[l];
  const ctas = ctasFor(l);
  return (
    <section className="vh" aria-labelledby="hero-title">
      <div className="vh__paint" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>

      <div className="mk-container vh__copy">
        <p className="vh__badge">
          <span className="vh__badge-tag">{c.badgeTag}</span>
          {c.badge}
        </p>
        <h1 id="hero-title" className="vh__title">
          <span className="vh__line">
            {c.titleBefore} <LanguageSwitch />
          </span>{" "}
          <span className="vh__line">
            <span className="vh__accent">{c.titleAccent}</span>
            {c.titleAfter ? ` ${c.titleAfter}` : null}
          </span>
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
        <div className="vh__works">
          <span className="vh__works-label">{c.worksWith}</span>
          <ul className="vh__logos">
            {heroWorksWith.map((w) => (
              <li key={w.name} className="vh-chip">
                {w.logo ? (
                  <img src={logo(w.logo)} alt="" width={18} height={18} />
                ) : (
                  <span className="vh-chip__letter" aria-hidden="true">
                    {w.name.charAt(0)}
                  </span>
                )}
                {w.name}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mk-container vh__product" role="img" aria-label={c.sceneLabel}>
        <div aria-hidden="true">
          <ProductWindow />
        </div>
      </div>
    </section>
  );
}
