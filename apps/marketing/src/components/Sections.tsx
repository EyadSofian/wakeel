import { ArrowRight, Check, Minus } from "lucide-react";
import type { ReactNode } from "react";
import { SUPPORT_EMAIL } from "../content/commercial";
import type { IntegrationStatus } from "../content/integrations";
import { STATUS_TONE } from "../content/integrations";
import { statusHelp, statusLabel, useStrings } from "../content/localized";
import { ctasFor } from "../content/nav";
import { photo } from "../content/photos";
import type { Faq } from "../content/platform";
import { type ProductShotId, shot } from "../content/product-shots";
import { localePath, useLocale } from "../i18n";
import { Button } from "./Button";
import "./sections.css";

export function SectionHead({
  kicker,
  title,
  lead,
  center,
  level = 2,
  id,
}: {
  kicker?: string;
  title: string;
  lead?: ReactNode;
  center?: boolean;
  level?: 1 | 2;
  id?: string;
}) {
  const H = level === 1 ? "h1" : "h2";
  return (
    <div className={`mk-section-head${center ? " mk-section-head--center" : ""}`}>
      {kicker ? <p className="mk-kicker">{kicker}</p> : null}
      <H id={id} className={level === 1 ? "mk-display-1" : "mk-display-2"}>
        {title}
      </H>
      {lead ? <p className="mk-lead">{lead}</p> : null}
    </div>
  );
}

export function PageHero({
  kicker,
  title,
  lead,
  children,
}: {
  kicker?: string;
  title: string;
  lead: string;
  children?: ReactNode;
}) {
  const ctas = ctasFor(useLocale());
  return (
    <section className="mk-page-hero">
      <div className="mk-container">
        <SectionHead kicker={kicker} title={title} lead={lead} level={1} />
        <div className="mk-page-hero__ctas">
          <Button href={ctas.primary.href} size="large">
            {ctas.primary.label}
          </Button>
          {children}
        </div>
      </div>
    </section>
  );
}

/** A real product screenshot in a browser frame, or nothing when it has not been captured. */
export function ProductFigure({ id, priority }: { id: ProductShotId | undefined; priority?: boolean }) {
  const s = shot(id, useLocale());
  if (!s) return null;
  return (
    <figure className="mk-shot">
      <div className="mk-shot__frame">
        <div className="mk-shot__bar" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <img
          src={s.file}
          alt={s.alt}
          width={s.width}
          height={s.height}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
        />
      </div>
    </figure>
  );
}

/** Two columns: heading and a way to ask on one side, the questions on the other. */
export function FaqList({ faqs, title, lead }: { faqs: readonly Faq[]; title?: string; lead?: string }) {
  const s = useStrings();
  const l = useLocale();
  if (faqs.length === 0) return null;
  return (
    <div className="mk-faq">
      <div className="mk-faq__intro">
        <h2 className="mk-display-3">{title ?? s.faq.questions}</h2>
        {lead ? <p className="mk-muted">{lead}</p> : null}
        <Button href={localePath(l, "/contact/")} variant="secondary">
          {s.faq.ask}
        </Button>
        <a className="mk-link mk-small" href={`mailto:${SUPPORT_EMAIL}`} dir="ltr">
          {SUPPORT_EMAIL}
        </a>
      </div>
      <div className="mk-faq__list">
        {faqs.map((f) => (
          <details key={f.q} className="mk-faq__item">
            <summary className="mk-faq__q">
              <span>{f.q}</span>
              <span className="mk-faq__icon" aria-hidden="true" />
            </summary>
            <p className="mk-faq__a">{f.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

export function CtaBand({ title, lead }: { title?: string; lead?: string }) {
  const s = useStrings();
  const l = useLocale();
  const ctas = ctasFor(l);
  return (
    <section className="mk-section mk-cta">
      <div className="mk-container mk-cta__inner">
        <div className="mk-cta__copy">
          <h2 className="mk-display-2">{title ?? s.cta.title}</h2>
          <p className="mk-lead">{lead ?? s.cta.lead}</p>
        </div>
        <div className="mk-cta__actions">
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
    </section>
  );
}

export function StatusBadge({ status }: { status: IntegrationStatus }) {
  const l = useLocale();
  return (
    <span className="mk-badge" data-tone={STATUS_TONE[status]} title={statusHelp(l, status)}>
      {statusLabel(l, status)}
    </span>
  );
}

export function Checklist({ items, negative }: { items: readonly string[]; negative?: boolean }) {
  return (
    <ul className="mk-checklist">
      {items.map((t) => (
        <li key={t}>
          {negative ? (
            <Minus size={18} strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Check size={18} strokeWidth={1.75} aria-hidden="true" />
          )}
          <span>{t}</span>
        </li>
      ))}
    </ul>
  );
}

/** A generated, reviewed image (photo or concept still life). */
export function PhotoFigure({ id, priority, className }: { id: string; priority?: boolean; className?: string }) {
  const p = photo(id);
  if (!p) return null;
  return (
    <figure className={`mk-photo ${className ?? ""}`.trim()}>
      <img
        src={p.file}
        alt={p.alt}
        width={p.width}
        height={p.height}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
      />
    </figure>
  );
}

export function Illustrative({ children }: { children?: string }) {
  const s = useStrings();
  return <span className="mk-illustrative">{children ?? s.common.illustrative}</span>;
}
