import { Link } from "@tanstack/react-router";
import { useT } from "../../i18n";

/**
 * The way back to sign in, for the `backAction` slot of {@link AuthLayout}.
 *
 * It belongs in the controls row beside the language and theme switches, not under the form: on a
 * short viewport a link below the form is under the fold, which is how a person ends up on a screen
 * with no way out. Every auth screen that is not sign-in itself carries this, in the same place.
 *
 * It takes no label. Four screens had their own copy of the same sentence under three different
 * message keys, which is three chances for them to drift apart.
 *
 * `redirect` carries on where the person was heading before they were asked to sign in, so going
 * back from Take a Demo does not lose it.
 */
export function BackToSignIn({ redirect }: { redirect?: string } = {}) {
  const t = useT();
  return (
    <Link to="/sign-in" search={redirect === undefined ? {} : { redirect }} className="wk-auth-back">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        <path
          d="M10 3.5 5.5 8l4.5 4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {t("auth.backToSignIn")}
    </Link>
  );
}
