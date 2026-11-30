import { useProviders, useStartSocialSignIn } from "../../api/queries";
import { useT } from "../../i18n";

/**
 * Google and GitHub, side by side, icon only (ADR-066 §4 as revised: Apple is out of scope for
 * this release and GitHub replaces it).
 *
 * A button appears only for a provider the server reports as configured, so there is never a
 * control here that cannot work. With nothing configured the whole block renders nothing, not a
 * row of disabled buttons — a greyed-out button still says "this exists, you just cannot have it",
 * which is not true of a deployment that simply has no credentials.
 *
 * The marks are files, not drawn here: a provider's logo is theirs, and an approximation of it is
 * both wrong and a trademark problem.
 *
 * `tint` says whether the mark is drawn in one colour taken from the theme. Google's G is
 * multicolour and must be shown exactly as supplied, so it is an image. GitHub's mark is a single
 * shape, and GitHub's brand guidance lists white and black as permitted colours and asks for the
 * highest-contrast option — a black mark on the dark theme's surface would be close to invisible,
 * which that same guidance rules out. A tinted mark is drawn through a CSS mask, so the shape is
 * still the official file and only the permitted colour changes.
 */
const MARKS: Record<string, { src: string; label: string; tint: boolean }> = {
  google: { src: "/auth/google-g.svg", label: "Google", tint: false },
  github: { src: "/auth/github-mark.svg", label: "GitHub", tint: true },
};

export function SocialProviders() {
  const t = useT();
  const providers = useProviders();
  const start = useStartSocialSignIn();
  const available = (providers.data ?? []).filter((p) => MARKS[p] !== undefined);

  if (available.length === 0) return null;

  return (
    <div className="flex flex-col gap-6">
      <p className="wk-auth-divider">
        <span>{t("auth.signIn.social")}</span>
      </p>
      <div className="grid grid-cols-2 gap-5">
        {available.map((provider) => {
          const mark = MARKS[provider];
          if (mark === undefined) return null;
          const label = t(provider === "google" ? "auth.signIn.withGoogle" : "auth.signIn.withGithub");
          return (
            <button
              key={provider}
              type="button"
              className="wk-auth-provider"
              aria-label={label}
              title={label}
              disabled={start.isPending}
              onClick={() => start.mutate(provider)}
            >
              {mark.tint ? (
                <span className="wk-auth-provider-mark" data-provider={provider} aria-hidden="true" />
              ) : (
                <img src={mark.src} alt="" width={20} height={20} aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
