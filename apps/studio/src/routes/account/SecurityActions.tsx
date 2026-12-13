import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Banner, Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "../../api/client";
import { useProblemText, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";

/**
 * Account security extras (ADR-099 §5): turning two-step verification off, and signing out every
 * other device. Both prove identity the way enrolment does: the password when the account has
 * one, otherwise a sign-in from the last ten minutes, which "Sign in again" gets.
 */

const codeOf = (e: unknown) => (e instanceof ApiError ? e.problem.code : undefined);

export function TurnOffTwoStep({ onSignInAgain, onDone }: { onSignInAgain: () => void; onDone: () => void }) {
  const t = useT();
  const say = useProblemText();
  const qc = useQueryClient();
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const off = useMutation({
    mutationFn: (body: { password?: string }) => api<void>("POST", "/v1/auth/mfa/disable", body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["session"] }),
  });
  const stale = codeOf(off.error) === "recent_sign_in_required";

  const submit = (e: FormEvent) => {
    e.preventDefault();
    off.mutate(needsPassword ? { password } : {}, {
      onSuccess: onDone,
      onError: (err) => {
        // The account has a password after all: ask for it, without showing the first refusal.
        if (codeOf(err) === "invalid_credentials" && !needsPassword) {
          setNeedsPassword(true);
          off.reset();
        }
      },
    });
  };

  return (
    <form className="flex flex-col gap-5 border-t border-hairline pt-6" onSubmit={submit} noValidate>
      <h2 className="text-body font-semibold text-primary">{t("securityExtras.offTitle")}</h2>
      <p className="text-small text-secondary">{t("securityExtras.offBody")}</p>
      {stale && off.error instanceof ApiError ? (
        <Banner tone="warning" title={say(off.error.problem).title}>
          <div className="flex flex-col gap-4">
            <span>{say(off.error.problem).fix}</span>
            <Button type="button" onClick={onSignInAgain}>
              {t("security.signInAgain")}
            </Button>
          </div>
        </Banner>
      ) : off.isError ? (
        <ProblemBanner error={off.error} />
      ) : null}
      {needsPassword ? (
        <Field label={t("security.passwordLabel")} help={t("security.passwordHelp")}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
      ) : null}
      <Button type="submit" variant="danger" disabled={off.isPending || (needsPassword && password === "")}>
        {off.isPending ? t("securityExtras.turningOff") : t("securityExtras.off")}
      </Button>
    </form>
  );
}

export function SignOutOtherDevices() {
  const t = useT();
  const revoke = useMutation({ mutationFn: () => api<void>("POST", "/v1/auth/sessions/revoke-others") });
  return (
    <section className="flex flex-col gap-5 border-t border-hairline pt-6">
      <h2 className="text-body font-semibold text-primary">{t("securityExtras.sessionsTitle")}</h2>
      <p className="text-small text-secondary">{t("securityExtras.sessionsBody")}</p>
      {revoke.isSuccess ? <Banner tone="success" title={t("securityExtras.signedOut")} /> : null}
      {revoke.isError ? <ProblemBanner error={revoke.error} /> : null}
      <Button onClick={() => revoke.mutate()} disabled={revoke.isPending}>
        {revoke.isPending ? t("securityExtras.signingOut") : t("securityExtras.signOutOthers")}
      </Button>
    </section>
  );
}
