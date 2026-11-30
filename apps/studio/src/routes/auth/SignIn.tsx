import { Link } from "@tanstack/react-router";
import { Button, Field, Input, PasswordInput } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { fieldErrors } from "../../api/client";
import { useSignIn, useSignUp } from "../../api/queries";
import { useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { useAfterAuth } from "./redirect";

const linkClass = "text-body font-medium text-accent-text hover:underline";

export function SignIn({ redirect }: { redirect?: string }) {
  const t = useT();
  const signIn = useSignIn();
  const after = useAfterAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const errors = fieldErrors(signIn.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn.mutate({ email, password }, { onSuccess: () => after(redirect) });
  };

  return (
    <AuthLayout heading={t("auth.signIn.heading")} subtitle={t("auth.signIn.subtitle")}>
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {signIn.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={signIn.error} /> : null}
        <Field label={t("auth.signIn.email")} error={errors["email"]}>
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
        <Field label={t("auth.signIn.password")} error={errors["password"]}>
          {(p) => (
            <PasswordInput
              {...p}
              size="large"
              autoComplete="current-password"
              required
              showLabel={t("auth.password.show")}
              hideLabel={t("auth.password.hide")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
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

export function SignUp({ redirect }: { redirect?: string }) {
  const t = useT();
  const signUp = useSignUp();
  const after = useAfterAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const errors = fieldErrors(signUp.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signUp.mutate({ name, email, password }, { onSuccess: () => after(redirect) });
  };

  return (
    <AuthLayout heading={t("auth.signUp.heading")} subtitle={t("auth.signUp.subtitle")}>
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {signUp.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={signUp.error} /> : null}
        <Field label={t("auth.signUp.name")} error={errors["name"]}>
          {(p) => (
            <Input
              {...p}
              size="large"
              dir="auto"
              autoComplete="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("auth.signUp.email")} error={errors["email"]}>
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
        <Field label={t("auth.signUp.password")} help={t("auth.signUp.passwordHelp")} error={errors["password"]}>
          {(p) => (
            <PasswordInput
              {...p}
              size="large"
              autoComplete="new-password"
              required
              showLabel={t("auth.password.show")}
              hideLabel={t("auth.password.hide")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="large" disabled={signUp.isPending}>
          {signUp.isPending ? t("auth.signUp.pending") : t("auth.signUp.submit")}
        </Button>
      </form>
      <p className="text-body text-secondary">
        {t("auth.signUp.haveAccountQuestion")}{" "}
        <Link to="/sign-in" search={redirect === undefined ? {} : { redirect }} className={linkClass}>
          {t("auth.signUp.haveAccountAction")}
        </Link>
      </p>
    </AuthLayout>
  );
}
