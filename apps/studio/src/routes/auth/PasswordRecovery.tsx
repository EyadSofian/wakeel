import { Link, useNavigate } from "@tanstack/react-router";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@wakeel/contracts";
import { Button, Field, Input, PasswordInput, PasswordStrength } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { fieldErrors } from "../../api/client";
import { useForgotPassword, useResetPassword } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { useConfirmedRedirect, useRedirectIfSignedIn } from "./redirect";
import { MIN_PASSWORD_LENGTH } from "./validation";

const linkClass = "text-body font-medium text-accent-text hover:underline";

/**
 * `/forgot-password` (ADR-066 §2.4). The confirmation is deliberately the same whether or not the
 * address has an account: a different screen here would turn the form into a way to find out which
 * addresses are registered.
 */
/**
 * The way back, on the controls line, exactly as Take a Demo carries it.
 *
 * Both recovery screens had it as a line under the form instead. That is in view while the form is
 * short, which these are, but it meant three auth screens with the back link in three places.
 */
function BackToSignIn({ label }: { label: string }) {
  return (
    <Link to="/sign-in" className="wk-auth-back">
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
      {label}
    </Link>
  );
}

export function ForgotPassword() {
  const t = useT();
  const ask = useForgotPassword();
  /*
   * Already signed in: leave. The same guard sign-in and Take a Demo carry. Someone with a live
   * session who wants a new password changes it in their account rather than through a reset link
   * sent to their inbox, and landing here with a session is almost always a stale tab.
   */
  const leaving = useRedirectIfSignedIn();
  const [email, setEmail] = useState("");
  const errors = fieldErrors(ask.error);
  // Enumeration-safe: the confirmation and this redirect happen for any address, registered or not.
  useConfirmedRedirect(ask.isSuccess, undefined);

  if (leaving) return null;

  if (ask.isSuccess) {
    return (
      <AuthLayout
        heading={t("auth.forgot.sentHeading")}
        subtitle={t("auth.forgot.subtitle")}
        backAction={<BackToSignIn label={t("auth.forgot.back")} />}
      >
        <p className="text-content text-secondary">{t("auth.forgot.sentBody", { email: email.trim() })}</p>
      </AuthLayout>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask.mutate({ email: email.trim() });
  };

  return (
    <AuthLayout
      heading={t("auth.forgot.heading")}
      subtitle={t("auth.forgot.subtitle")}
      backAction={<BackToSignIn label={t("auth.forgot.back")} />}
    >
      <form className="wk-auth-enter flex flex-col gap-6" onSubmit={submit} noValidate>
        {ask.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={ask.error} /> : null}
        <Field label={t("auth.forgot.email")} error={errors["email"]}>
          {(p) => (
            <Input
              {...p}
              size="large"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="large" className="wk-auth-cta" disabled={ask.isPending}>
          {ask.isPending ? t("auth.forgot.pending") : t("auth.forgot.submit")}
        </Button>
      </form>
    </AuthLayout>
  );
}

/** `/reset-password?token=…`: the page the emailed link lands on. */
export function ResetPassword({ token }: { token: string | undefined }) {
  const t = useT();
  const reset = useResetPassword();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problem, setProblem] = useState<"short" | "mismatch" | undefined>();
  useConfirmedRedirect(reset.isSuccess, "password-updated");

  // A link with no token never reached the form; say so rather than failing on submit.
  if (token === undefined || token === "") {
    return (
      <AuthLayout heading={t("auth.reset.invalidHeading")} subtitle={t("auth.reset.subtitle")}>
        <p className="text-content text-secondary">{t("auth.reset.invalidBody")}</p>
        <p className="text-body text-secondary">
          <Link to="/forgot-password" className={linkClass}>
            {t("auth.reset.requestNew")}
          </Link>
        </p>
      </AuthLayout>
    );
  }

  if (reset.isSuccess) {
    return (
      <AuthLayout heading={t("auth.reset.doneHeading")} subtitle={t("auth.reset.subtitle")}>
        <p className="text-content text-secondary">{t("auth.reset.doneBody")}</p>
        <Button
          variant="primary"
          size="large"
          className="wk-auth-cta"
          onClick={() => void navigate({ to: "/sign-in" })}
        >
          {t("auth.signIn.submit")}
        </Button>
      </AuthLayout>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD_LENGTH) return setProblem("short");
    if (password !== confirm) return setProblem("mismatch");
    setProblem(undefined);
    reset.mutate({ token, password });
  };

  return (
    <AuthLayout heading={t("auth.reset.heading")} subtitle={t("auth.reset.subtitle")}>
      <form className="wk-auth-enter flex flex-col gap-6" onSubmit={submit} noValidate>
        {reset.isError ? <ProblemBanner error={reset.error} /> : null}
        <Field
          label={t("auth.reset.password")}
          error={problem === "short" ? t("auth.error.passwordTooShort") : undefined}
        >
          {(p) => (
            <PasswordInput
              {...p}
              size="large"
              autoComplete="new-password"
              required
              showLabel={t("auth.password.show")}
              hideLabel={t("auth.password.hide")}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setProblem(undefined);
              }}
            />
          )}
        </Field>
        {/* The same meter and the same rule as Take a Demo: one password experience, not two. */}
        <PasswordStrength
          value={password}
          minimum={PASSWORD_MIN_LENGTH}
          maximum={PASSWORD_MAX_LENGTH}
          labels={{
            meter: t("auth.password.meter"),
            requirements: t("auth.password.requirements"),
            rule: t("auth.password.rule"),
            advice: t("auth.password.advice"),
            hint: t("auth.password.hint"),
            tooShort: t("auth.password.tooShort"),
            weak: t("auth.password.weak"),
            fair: t("auth.password.fair"),
            strong: t("auth.password.strong"),
          }}
        />
        <Field
          label={t("auth.reset.confirm")}
          error={problem === "mismatch" ? t("auth.error.passwordMismatch") : undefined}
        >
          {(p) => (
            <PasswordInput
              {...p}
              size="large"
              autoComplete="new-password"
              required
              showLabel={t("auth.password.show")}
              hideLabel={t("auth.password.hide")}
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value);
                setProblem(undefined);
              }}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="large" className="wk-auth-cta" disabled={reset.isPending}>
          {reset.isPending ? t("auth.reset.pending") : t("auth.reset.submit")}
        </Button>
      </form>
    </AuthLayout>
  );
}
