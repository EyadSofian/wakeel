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
 */
const MARKS: Record<string, { src: string; label: string }> = {
  google: { src: "/auth/google-g.svg", label: "Google" },
  github: { src: "/auth/github-mark.svg", label: "GitHub" },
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
              <img src={mark.src} alt="" width={20} height={20} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
