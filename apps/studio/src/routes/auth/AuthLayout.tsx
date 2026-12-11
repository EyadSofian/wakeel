import { BRAND } from "@wakeel/config/brand";
import { ThemeToggle } from "@wakeel/ui";
import type { ReactNode } from "react";
import { useT } from "../../i18n";
import { HeroPrompt } from "./HeroPrompt";
import { LanguageSwitcher } from "./LanguageSwitcher";

/**
 * The shell every authentication screen shares (ADR-066, which supersedes design system §5.14 for
 * these routes): one artwork layer behind a rounded split shell, the brand on the start side and
 * the form on the end side.
 *
 * `AuthBackdrop` and the brand panel's artwork are the same image declared twice at the same
 * viewport-fixed position, so the artwork inside the panel continues the artwork behind the page
 * exactly. See the note at the top of `packages/ui/src/auth.css`.
 */
export function AuthLayout({ heading, subtitle, backAction, children }: AuthLayoutProps) {
  const t = useT();
  return (
    <main className="wk-auth">
      <AuthBackdrop />
      <div className="wk-auth-shell">
        <AuthBrandPanel />
        <section className="wk-auth-form-panel wk-scroll">
          {/*
            On a phone the brand panel is not rendered, so the mark joins this row (V8). Both
            controls are the same height, borderless and visually equal weight (V4).
          */}
          <div className="wk-auth-form-top">
            {/*
              The way home on a phone.

              The brand panel carries that link on a wide screen, and it is display:none below
              900px -- so without this a phone had no way back to the public site at all. Same
              destination, same silence on hover: a logo, not a decorated link.
            */}
            <a className="wk-auth-home" href={`https://${BRAND.domain}/`} aria-label={t("auth.home.label")}>
              <img
                src={BRAND.logo.markSmall}
                srcSet={`${BRAND.logo.markSmall} 160w, ${BRAND.logo.markSmall2x} 320w`}
                sizes="64px"
                width={160}
                height={96}
                alt=""
                className="wk-auth-card-mark"
                decoding="async"
              />
            </a>
            {backAction}
            <div className="wk-auth-form-controls">
              <LanguageSwitcher label={t("auth.language.label")} />
              <ThemeToggle
                size="large"
                quiet
                labels={{ toLight: t("auth.theme.toLight"), toDark: t("auth.theme.toDark") }}
              />
            </div>
          </div>
          <div className="wk-auth-form-body">
            <div className="wk-auth-form-column wk-auth-enter">
              <div className="flex flex-col gap-5">
                <h1 className="wk-auth-heading">{heading}</h1>
                <p className="wk-auth-subtitle">{subtitle}</p>
                <span aria-hidden="true" className="wk-auth-rule" />
              </div>
              {children}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}

export interface AuthLayoutProps {
  heading: string;
  subtitle: string;
  /** The way back, on the same line as the language and theme controls. */
  backAction?: ReactNode;
  children: ReactNode;
}

/** Decorative only: hidden from assistive technology and never in the way of the pointer. */
function AuthBackdrop() {
  return <div className="wk-auth-backdrop" aria-hidden="true" />;
}

function AuthBrandPanel() {
  const t = useT();
  return (
    <aside className="wk-auth-brand">
      <div className="wk-auth-brand-scrim" aria-hidden="true" />
      {/*
        The lockup is the way back to the public site.
        
        There was no way out of this screen before: somebody who followed a sign-in link and
        then wanted to read about the product had the Back button or nothing. An absolute URL,
        because the public site and the Studio are different applications on one origin and
        `/` inside the Studio router is the product, not the site.
      */}
      <a className="wk-auth-home" href={`https://${BRAND.domain}/`}>
        {/*
          The approved mark, unaltered — resolution derivatives of the master, never a redraw
          (ADR-066 B1). Two of them, chosen by the browser: the 14 KB one is enough at 44px on a
          normal display, and only a dense screen pays for the 44 KB one. Width and height are
          declared so the box is reserved before either arrives.
        */}
        <img
          src={BRAND.logo.markSmall}
          srcSet={`${BRAND.logo.markSmall} 160w, ${BRAND.logo.markSmall2x} 320w`}
          sizes="88px"
          width={160}
          height={96}
          alt=""
          className="wk-auth-mark"
          decoding="async"
          fetchPriority="high"
        />
        {/* The one deliberate bilingual lockup; the rest of the screen is in a single language. */}
        <span className="flex flex-col">
          <span lang="ar" dir="rtl" className="wk-auth-lockup-ar">
            {t("brand.nameAr")}
          </span>
          <span lang="en" dir="ltr" className="wk-auth-lockup-en">
            {t("brand.name")}
          </span>
        </span>
      </a>
      <div className="wk-auth-brand-copy">
        <h2 className="wk-auth-hero-heading">{t("auth.hero.heading")}</h2>
        <p className="wk-auth-hero-description">{t("auth.hero.description")}</p>
        <span aria-hidden="true" className="wk-auth-rule" />
        <HeroPrompt />
      </div>
    </aside>
  );
}
