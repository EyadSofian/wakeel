import { BRAND } from "@wakeel/config/brand";
import { ThemeToggle } from "@wakeel/ui";
import type { ReactNode } from "react";
import { type MessageKey, useT } from "../../i18n";
import { AuthScene } from "./AuthScene";
import { LanguageSwitcher } from "./LanguageSwitcher";

/**
 * The shell every authentication screen shares (ADR-094, which replaces ADR-066's look): the form
 * as one white card on the canvas on the start side, and a solid turquoise brand panel on the end
 * side with the heading, a working agent drawn from the Studio's own parts (`AuthScene`) and, on
 * sign-up, the steps the person is about to take. No artwork behind the page, no gradient, no blur.
 * Under 900 px the brand panel is not rendered and the form takes the screen (ADR-066 V8).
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
          {backAction}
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
  /** The way back, on the same line as the language and theme controls. */
  backAction?: ReactNode;
  /** Which brand panel: sign-in's, or sign-up's with the steps strip (ADR-094). */
  panel?: "sign-in" | "sign-up";
  children: ReactNode;
}

const STEPS: MessageKey[] = ["auth.steps.one", "auth.steps.two", "auth.steps.three"];

function BrandPanel({ panel }: { panel: "sign-in" | "sign-up" }) {
  const t = useT();
  return (
    <aside className="wk-signin__brand" aria-label={t("brand.name")}>
      <div className="wk-signin__pitch">
        <h2 className="wk-signin__pitch-heading" dir="auto">
          {t("auth.hero.heading")}
        </h2>
        <p className="wk-signin__pitch-line" dir="auto">
          {t("auth.hero.description")}
        </p>
      </div>
      <AuthScene />
      {panel === "sign-up" ? (
        <ol className="wk-signin__steps" aria-label={t("auth.steps.label")}>
          {STEPS.map((key, i) => (
            <li key={key} aria-current={i === 0 ? "step" : undefined}>
              <span className="wk-signin__step-number">{i + 1}</span>
              <span dir="auto">{t(key)}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </aside>
  );
}
