import { Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { useRecoverTwoFactor, useVerifyTwoFactor } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";

const linkClass = "text-body font-medium text-accent-text hover:underline";

/**
 * The second step of signing in, once the password is accepted and the account has two-factor on
 * (ADR-066 §D).
 *
 * Not a route: it replaces the sign-in form in place. The challenge lives in a short-lived cookie
 * the server set, so a page the person could navigate to directly or reload would strand them.
 */
export function TwoFactorChallenge({ onDone }: { onDone: () => void }) {
  const t = useT();
  const verify = useVerifyTwoFactor();
  const recover = useRecoverTwoFactor();
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  const active = useRecovery ? recover : verify;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (trimmed === "") return;
    active.mutate({ code: trimmed }, { onSuccess: onDone });
  };

  return (
    <AuthLayout
      heading={t(useRecovery ? "auth.mfa.recoveryHeading" : "auth.mfa.challengeHeading")}
      subtitle={t(useRecovery ? "auth.mfa.recoverySubtitle" : "auth.mfa.challengeSubtitle")}
    >
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {active.isError ? <ProblemBanner error={active.error} /> : null}
        <Field label={t(useRecovery ? "auth.mfa.recoveryCode" : "auth.mfa.code")}>
          {(p) => (
            <Input
              {...p}
              size="large"
              // A one-time code: never a password manager's business, and the keypad on a phone.
              autoComplete="one-time-code"
              inputMode={useRecovery ? "text" : "numeric"}
              dir="ltr"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="large" className="wk-auth-cta" disabled={active.isPending}>
          {active.isPending ? t("auth.mfa.pending") : t("auth.mfa.verify")}
        </Button>
      </form>
      <p className="text-body text-secondary">
        <button
          type="button"
          className={linkClass}
          onClick={() => {
            setUseRecovery((on) => !on);
            setCode("");
          }}
        >
          {t(useRecovery ? "auth.mfa.useCode" : "auth.mfa.useRecovery")}
        </button>
      </p>
    </AuthLayout>
  );
}
