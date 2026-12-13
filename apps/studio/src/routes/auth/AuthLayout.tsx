import { BRAND } from "@wakeel/config/brand";
import { ThemeToggle } from "@wakeel/ui";
import type { ReactNode } from "react";
import { useT } from "../../i18n";
import { AuthShowcase } from "./AuthShowcase";
import { ChannelMarquee } from "./ChannelMarquee";
import { LanguageSwitcher } from "./LanguageSwitcher";

/**
 * The shell every authentication screen shares (ADR-094, which replaces ADR-066's look): the form
 * as one white card on the canvas on the start side, and a solid turquoise brand panel on the end
 * side with the heading and the Studio as it looks once you are in (`AuthShowcase`, ADR-095). No
 * artwork behind the page, no gradient, no blur.
 * Under 900 px the brand panel is not rendered and the form takes the screen (ADR-066 V8).
 *
 * ADR-100: from 900 px the page itself never scrolls. The brand panel holds still at the full
 * height of the window and only the form column scrolls, inside itself. Below 900 px the page
 * scrolls as any page does.
 */
export function AuthLayout({ heading, subtitle, backAction, panel = "sign-in", children }: AuthLayoutProps) {
  const t = useT();
  return (
    <main className="wk-signin">
      <section className="wk-signin__form wk-scroll">
        <div className="wk-signin__top">
          <a className="wk-signin__home" href={`https://${BRAND.domain}/`} aria-label={t("auth.home.label")}>
            <img
              src={BRAND.logo.markSmall}
              srcSet={`${BRAND.logo.markSmall} 160w, ${BRAND.logo.markSmall2x} 320w`}
              sizes="40px"
              width={160}
              height={96}
              alt=""
              className="wk-signin__mark"
              decoding="async"
            />
            <span className="wk-signin__name">{t("brand.name")}</span>
          </a>
          <div className="wk-signin__controls">
            <LanguageSwitcher label={t("auth.language.label")} />
            <ThemeToggle
              size="large"
              quiet
              labels={{ toLight: t("auth.theme.toLight"), toDark: t("auth.theme.toDark") }}
            />
          </div>
        </div>
        <div className="wk-signin__center">
          <div className="wk-signin__card wk-auth-enter">
            <div className="wk-signin__titles">
              {backAction}
              <h1 className="wk-signin__heading" dir="auto">
                {heading}
              </h1>
              <p className="wk-signin__subtitle" dir="auto">
                {subtitle}
              </p>
            </div>
            {children}
          </div>
        </div>
      </section>
      <BrandPanel panel={panel} />
    </main>
  );
}

export interface AuthLayoutProps {
  heading: string;
  subtitle: string;
  /** The way back ("Back to sign in"), just above the heading (Eyad, 2026-12-13). */
  backAction?: ReactNode;
  /** Which brand panel: sign-in's, or sign-up's with the steps strip (ADR-094). */
  panel?: "sign-in" | "sign-up";
  children: ReactNode;
}

function BrandPanel({ panel }: { panel: "sign-in" | "sign-up" }) {
  const t = useT();
  const signUp = panel === "sign-up";
  return (
    <aside className="wk-signin__brand" aria-label={t("brand.name")}>
      {/* Keyed by the screen, so moving between sign-in and sign-up plays the panel in again. */}
      <div key={panel} className="wk-signin__pitch">
        <h2 className="wk-signin__pitch-heading" dir="auto">
          {signUp ? t("auth.show.signUpHeading") : t("auth.hero.heading")}
        </h2>
        <p className="wk-signin__pitch-line" dir="auto">
          {signUp ? t("auth.show.signUpLine") : t("auth.hero.description")}
        </p>
      </div>
      <div className="wk-signin__stage">
        <AuthShowcase key={`show-${panel}`} panel={panel} />
      </div>
      <ChannelMarquee order={6} />
    </aside>
  );
}
