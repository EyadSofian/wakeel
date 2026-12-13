import { Link } from "@tanstack/react-router";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@wakeel/contracts/browser";
import { Banner, Button, Field, Input, PasswordInput, PasswordStrength } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { fieldErrors } from "../../api/client";
import { useProviders, useSignIn, useSignUp } from "../../api/queries";
import type { MessageKey } from "../../i18n";
import { useT } from "../../i18n";
import type { AuthNotice } from "../../router";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { useAfterAuth, useRedirectIfSignedIn } from "./redirect";
import { SocialProviders } from "./SocialProviders";
import { TwoFactorChallenge } from "./TwoFactorChallenge";
import { type AuthField, type FieldProblems, validateSignIn, validateSignUp } from "./validation";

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
  const hasProvider = (useProviders().data ?? []).length > 0;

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
      {/*
        ADR-094: the providers the api reports come first (Google in production), then the email
        form for accounts that have a password. Nothing is drawn for a provider that is not set up.
      */}
      <SocialProviders />
      {hasProvider ? (
        <p className="wk-auth-divider">
          <span>{t("auth.signIn.withEmail")}</span>
        </p>
      ) : null}
      {/* The fields stagger, not just the two blocks the column holds. */}
      <form className="wk-auth-enter flex flex-col gap-6" onSubmit={submit} noValidate>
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
        <Button type="submit" variant="primary" size="large" disabled={signIn.isPending}>
          {signIn.isPending ? t("auth.signIn.pending") : t("auth.signIn.submit")}
        </Button>
      </form>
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
  const signUp = useSignUp();
  const after = useAfterAuth();
  /*
   * Already signed in: leave.
   *
   * This was dropped once when the password form became Take a Demo, and Back after signing in
   * landed here and stayed — the one place in the product a signed-in person could get stuck
   * outside it. The mirror of RequireSession, and the same guard /sign-in has.
   */
  const leaving = useRedirectIfSignedIn(redirect);
  const providers = useProviders();
  const hasProvider = (providers.data ?? []).length > 0;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const { errorFor, setLocal, clear } = useFieldErrors(signUp.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const problems = validateSignUp({ name, email, password, confirm });
    setLocal(problems);
    if (Object.keys(problems).length > 0) return;
    // The confirmation is a local check only; SignUpRequest is a strict object and the second copy
    // of the password has no reason to cross the network.
    signUp.mutate({ name: name.trim(), email: email.trim(), password }, { onSuccess: () => after(redirect) });
  };

  if (leaving) return null;

  return (
    <AuthLayout
      panel="sign-up"
      heading={t("auth.demo.heading")}
      subtitle={t("auth.demo.subtitle")}
      backAction={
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
          {t("auth.demo.back")}
        </Link>
      }
    >
      <div className="wk-auth-enter flex flex-col gap-6">
        {/*
          What they are getting, before anything is asked for. A free trial whose length is not
          stated until after you have handed over an address is the kind of thing people are right
          to distrust.
        */}
        <ul className="flex flex-col gap-3 text-body text-secondary" dir="auto">
          <li>{t("auth.demo.pointDuration")}</li>
          <li>{t("auth.demo.pointNoCard")}</li>
          <li>{t("auth.demo.pointKeep")}</li>
        </ul>

        {/*
          Google first, because it is one press and it arrives already confirmed. The form below is
          for everyone who has not got a Google account — requiring one turns those people away,
          and the verification behind the form is what makes opening it safe.
        */}
        {hasProvider ? <SocialProviders /> : null}

        {hasProvider ? (
          <p className="wk-auth-divider">
            <span>{t("auth.demo.or")}</span>
          </p>
        ) : null}

        <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
          {signUp.isError && Object.keys(fieldErrors(signUp.error)).length === 0 ? (
            <ProblemBanner error={signUp.error} />
          ) : null}
          <Field label={t("auth.signUp.name")} error={errorFor("name")}>
            {(p) => (
              <Input
                {...p}
                size="large"
                dir="auto"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  clear("name");
                }}
              />
            )}
          </Field>
          <Field label={t("auth.signUp.email")} error={errorFor("email")}>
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
          {/* No help text: the meter row below says the same thing, and twice is clutter. */}
          <Field label={t("auth.signUp.password")} error={errorFor("password")}>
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
                  clear("password");
                  clear("confirm");
                }}
              />
            )}
          </Field>
          {/*
            Advisory, and under the field where the choice is made. The server enforces length and
            nothing else, so the tooltip says exactly that; the form still validates on
            validateSignUp, never on the band.
          */}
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
              good: t("auth.password.good"),
              strong: t("auth.password.strong"),
            }}
          />
          <Field label={t("auth.signUp.confirm")} help={t("auth.signUp.confirmHelp")} error={errorFor("confirm")}>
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
                  clear("confirm");
                }}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" size="large" disabled={signUp.isPending}>
            {signUp.isPending ? t("auth.signUp.pending") : t("auth.demo.submit")}
          </Button>
        </form>

        {/* Said once, at the point of handing the address over, rather than in a banner above. */}
        <p className="text-micro text-secondary" dir="auto">
          {t("auth.demo.verifyNote")}
        </p>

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
