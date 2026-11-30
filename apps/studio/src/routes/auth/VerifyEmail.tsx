import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@wakeel/ui";
import { useEffect, useRef } from "react";
import { useSession, useVerifyEmail } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { useConfirmedRedirect } from "./redirect";

const linkClass = "text-body font-medium text-accent-text hover:underline";

/**
 * `/verify-email?token=…`: where the emailed link lands (ADR-066 §2.3).
 *
 * The token is spent on arrival rather than behind a button, because the person has already
 * clicked once and a second click asks them to confirm something they cannot evaluate. No session
 * is needed: holding the token is the proof.
 */
export function VerifyEmail({ token }: { token: string | undefined }) {
  const t = useT();
  const verify = useVerifyEmail();
  const session = useSession();
  const navigate = useNavigate();
  // StrictMode mounts twice in development; the token is only worth sending once.
  const sent = useRef(false);

  /*
   * Where a verified address goes next depends on whether this browser is signed in: a person who
   * verified from the same session continues into the product, and one who opened the link in a
   * different browser is sent to sign in and told why. Waiting for the session query to settle
   * first stops the second case being sent to the wrong one of those.
   */
  const signedOut = session.data === null;
  useConfirmedRedirect(
    verify.isSuccess && !session.isPending,
    signedOut ? "email-verified" : undefined,
    signedOut ? "/sign-in" : "/",
  );

  useEffect(() => {
    if (token === undefined || token === "" || sent.current) return;
    sent.current = true;
    verify.mutate({ token });
  }, [token, verify]);

  if (token === undefined || token === "") {
    return (
      <AuthLayout heading={t("auth.verify.invalidHeading")} subtitle={t("auth.verify.heading")}>
        <p className="text-content text-secondary">{t("auth.verify.invalidBody")}</p>
        <p className="text-body text-secondary">
          <Link to="/sign-in" className={linkClass}>
            {t("auth.forgot.back")}
          </Link>
        </p>
      </AuthLayout>
    );
  }

  if (verify.isSuccess) {
    return (
      <AuthLayout heading={t("auth.verify.doneHeading")} subtitle={t("auth.verify.heading")}>
        <p className="text-content text-secondary">{t("auth.verify.doneBody")}</p>
        <Button
          variant="primary"
          size="large"
          className="wk-auth-cta"
          onClick={() => void navigate({ to: session.data === null ? "/sign-in" : "/" })}
        >
          {t("auth.verify.continue")}
        </Button>
      </AuthLayout>
    );
  }

  if (verify.isError) {
    return (
      <AuthLayout heading={t("auth.verify.invalidHeading")} subtitle={t("auth.verify.heading")}>
        <ProblemBanner error={verify.error} />
        <p className="text-body text-secondary">
          <Link to="/sign-in" className={linkClass}>
            {t("auth.forgot.back")}
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout heading={t("auth.verify.heading")} subtitle={t("auth.verify.pending")}>
      <p className="text-content text-secondary" aria-live="polite">
        {t("auth.verify.pending")}
      </p>
    </AuthLayout>
  );
}
