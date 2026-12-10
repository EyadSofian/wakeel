import { Link } from "@tanstack/react-router";
import { Banner, Button, Field, Input, PasswordInput } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { fieldErrors } from "../../api/client";
import { useProviders, useSignIn } from "../../api/queries";
import type { MessageKey } from "../../i18n";
import { useT } from "../../i18n";
import type { AuthNotice } from "../../router";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { useAfterAuth, useRedirectIfSignedIn } from "./redirect";
import { SocialProviders } from "./SocialProviders";
import { TwoFactorChallenge } from "./TwoFactorChallenge";
import { type AuthField, type FieldProblems, validateSignIn } from "./validation";

const linkClass = "text-body font-medium text-accent-text hover:underline";

/**
 * Merges the two sources of field errors. A local problem wins while it stands, because it is the
 * more recent judgement of what the user just typed; otherwise the server's problem shows.
 */
function useFieldErrors(error: unknown) {
  const t = useT();
  const [local, setLocal] = useState<FieldProblems>({});
  const fromServer = fieldErrors(error);
  return {
    errorFor: (field: AuthField): string | undefined => {
      const key = local[field];
      return key === undefined ? fromServer[field] : t(key);
    },
    setLocal,
    /** Clears one field's complaint as soon as the user edits it, so it never goes stale. */
    clear: (field: AuthField) =>
      setLocal((current) => (current[field] === undefined ? current : { ...current, [field]: undefined })),
  };
}

/*
 * A notice is what the screen the user came from asked this one to say: the password was changed,
 * the address was verified, the session ended. It is shown here rather than on the screen that did
 * the work, because that screen is on its way out and a message the user has to read before a
 * redirect is a message they will miss.
 */
const NOTICE_TITLE: Record<AuthNotice, MessageKey> = {
  "password-updated": "auth.notice.passwordUpdated",
  "email-verified": "auth.notice.emailVerified",
  "session-expired": "auth.notice.sessionExpired",
};

export function SignIn({ redirect, notice }: { redirect?: string; notice?: AuthNotice }) {
  const t = useT();
  const signIn = useSignIn();
  const after = useAfterAuth();
  // Already signed in, arriving here by Back, a bookmark or a typed address: move on.
  const leaving = useRedirectIfSignedIn(redirect);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const { errorFor, setLocal, clear } = useFieldErrors(signIn.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems = validateSignIn({ email, password });
    setLocal(problems);
    if (Object.keys(problems).length > 0) return;
    signIn.mutate(
      { email: email.trim(), password, rememberMe },
      {
        // Two-factor accounts stop here: the password was right, but there is no session until a
        // code is accepted, so the form is replaced by the challenge rather than navigating away.
        onSuccess: (result) => {
          if ("twoFactorRequired" in result) setChallenge(true);
          else after(redirect);
        },
      },
    );
  };

  if (leaving) return null;
  if (challenge) return <TwoFactorChallenge onDone={() => after(redirect)} />;

  return (
    <AuthLayout heading={t("auth.signIn.heading")} subtitle={t("auth.signIn.subtitle")}>
      {notice === undefined ? null : (
        <Banner tone={notice === "session-expired" ? "warning" : "success"} title={t(NOTICE_TITLE[notice])} />
      )}
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {signIn.isError && Object.keys(fieldErrors(signIn.error)).length === 0 ? (
          <ProblemBanner error={signIn.error} />
        ) : null}
        <Field label={t("auth.signIn.email")} error={errorFor("email")}>
          {(p) => (
            <Input
              {...p}
              size="large"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clear("email");
              }}
            />
          )}
        </Field>
        <Field label={t("auth.signIn.password")} error={errorFor("password")}>
          {(p) => (
            <PasswordInput
              {...p}
              size="large"
              autoComplete="current-password"
              required
              showLabel={t("auth.password.show")}
              hideLabel={t("auth.password.hide")}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clear("password");
              }}
            />
          )}
        </Field>
        {/* Both of these now have real behaviour behind them (ADR-066 §2.4, §2.5). */}
        <div className="flex items-center justify-between gap-5">
          <label className="flex cursor-pointer items-center gap-4 text-body text-secondary">
            <input
              type="checkbox"
              className="wk-auth-checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            {t("auth.signIn.remember")}
          </label>
          <Link to="/forgot-password" className={linkClass}>
            {t("auth.signIn.forgot")}
          </Link>
        </div>
        <Button type="submit" variant="primary" size="large" className="wk-auth-cta" disabled={signIn.isPending}>
          {signIn.isPending ? t("auth.signIn.pending") : t("auth.signIn.submit")}
        </Button>
      </form>
      <SocialProviders />
      <p className="text-body text-secondary">
        {t("auth.signIn.createQuestion")}{" "}
        <Link to="/sign-up" search={redirect === undefined ? {} : { redirect }} className={linkClass}>
          {t("auth.signIn.createAction")}
        </Link>
      </p>
    </AuthLayout>
  );
}

/**
 * Take a Demo: the public way in (ADR-078 §9).
 *
 * There is no password form here any more. A new public account is created with Google, so the
 * screen's job is to say what the person is about to get — a 48-hour free trial — and then get
 * out of the way. The password path still exists for the accounts that already have one, which
 * is why "Already have an account? Sign in" stays.
 *
 * The trial length is stated before anything is asked for, not after, because a free trial with
 * an undisclosed length is the kind of thing people are right to distrust.
 */
export function SignUp({ redirect }: { redirect?: string }) {
  const t = useT();
  /*
   * Already signed in: leave.
   *
   * This was dropped when the password form became Take a Demo, which made Back after signing in
   * land on this screen and stay there — the one place in the product a signed-in person could get
   * stuck outside it. The mirror of RequireSession, and the same guard /sign-in has.
   */
  const leaving = useRedirectIfSignedIn(redirect);
  /*
   * Whether there is anything to offer.
   *
   * With no provider configured, SocialProviders correctly renders nothing — a disabled button
   * would claim a provider exists that cannot work. But on this screen that left the whole page
   * with no action at all: the 48 hours were explained and there was no way to take them. A
   * deployment with no Google credentials is a real state, and saying so is better than a page
   * that looks finished and does nothing.
   */
  const providers = useProviders();
  const hasProvider = (providers.data ?? []).length > 0;

  if (leaving) return null;

  return (
    <AuthLayout heading={t("auth.demo.heading")} subtitle={t("auth.demo.subtitle")}>
      <div className="flex flex-col gap-6">
        <p className="text-body text-secondary" dir="auto">
          {t("auth.demo.body")}
        </p>
        <ul className="flex flex-col gap-3 text-body text-secondary" dir="auto">
          <li>{t("auth.demo.pointDuration")}</li>
          <li>{t("auth.demo.pointNoCard")}</li>
          <li>{t("auth.demo.pointKeep")}</li>
        </ul>
        {hasProvider ? (
          <SocialProviders />
        ) : providers.isPending ? null : (
          <Banner tone="warning" title={t("auth.demo.noProvider")}>
            {t("auth.demo.noProviderFix")}
          </Banner>
        )}
        <p className="text-body text-secondary">
          {t("auth.signUp.haveAccountQuestion")}{" "}
          <Link to="/sign-in" search={redirect === undefined ? {} : { redirect }} className={linkClass}>
            {t("auth.signUp.haveAccountAction")}
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
