import { useProviders, useStartSocialSignIn } from "../../api/queries";
import { useT } from "../../i18n";

/**
 * Continue with Google (ADR-078 §9).
 *
 * Google is the only provider. GitHub was removed on 2026-12-10 — its client secret had been
 * exposed, it never had production credentials, and a second provider is a second thing to keep
 * secure for no product gain. Apple was already out of scope (ADR-066 revision).
 *
 * The button appears only when the server reports Google as configured, so there is never a
 * control here that cannot work. With nothing configured this renders nothing, rather than a
 * disabled button: a greyed-out button still says "this exists, you just cannot have it", which
 * is not true of a deployment that simply has no credentials.
 *
 * Full width and labelled, not an icon in a row of two, because it is now the way in rather than
 * an alternative to a form beside it. The G is the supplied file, never redrawn: a provider's
 * logo is theirs, and an approximation is both wrong and a trademark problem.
 */
export function SocialProviders() {
  const t = useT();
  const providers = useProviders();
  const start = useStartSocialSignIn();
  const hasGoogle = (providers.data ?? []).includes("google");

  if (!hasGoogle) return null;

  return (
    <button
      type="button"
      className="wk-auth-provider wk-auth-provider-wide"
      disabled={start.isPending}
      onClick={() => start.mutate("google")}
    >
      <img src="/auth/google-g.svg" alt="" width={20} height={20} aria-hidden="true" />
      <span>{t("auth.signIn.withGoogle")}</span>
    </button>
  );
}
