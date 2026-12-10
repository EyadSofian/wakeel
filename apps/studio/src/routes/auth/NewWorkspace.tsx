import { useNavigate } from "@tanstack/react-router";
import { Banner, Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useState } from "react";
import { ApiError, fieldErrors } from "../../api/client";
import { useCreateWorkspace, useSendVerification, useSession } from "../../api/queries";
import { useT } from "../../i18n";
import { slugFrom } from "../../lib/slug";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";

/** First run: a signed-in user with no workspace creates one and becomes its owner. */
export function NewWorkspace() {
  const t = useT();
  const create = useCreateWorkspace();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const errors = fieldErrors(create.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate(
      { name, slug },
      { onSuccess: (w) => void navigate({ to: "/w/$workspaceId", params: { workspaceId: w.id } }) },
    );
  };

  /*
   * The api decides who has to confirm their address, not this screen.
   *
   * Accounts made before the rule came in are let through, and the Studio has no way of knowing
   * where that line falls — so it asks, by trying, and shows this when the answer comes back. The
   * alternative, hiding the form from anyone whose address is unconfirmed, would shut out every
   * account that predates the rule, which is the thing the cut-off exists to prevent.
   */
  const needsVerification = create.error instanceof ApiError && create.error.problem.code === "email_not_verified";
  if (needsVerification) return <VerifyFirst />;

  return (
    <AuthLayout heading={t("auth.newWorkspace.heading")} subtitle={t("auth.newWorkspace.subtitle")}>
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {create.isError && Object.keys(errors).length === 0 ? <ProblemBanner error={create.error} /> : null}
        <Field label={t("auth.newWorkspace.name")} help={t("auth.newWorkspace.nameHelp")} error={errors["name"]}>
          {(p) => (
            <Input
              {...p}
              size="large"
              dir="auto"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!slugEdited) setSlug(slugFrom(e.target.value));
              }}
            />
          )}
        </Field>
        <Field label={t("auth.newWorkspace.slug")} help={t("auth.newWorkspace.slugHelp")} error={errors["slug"]}>
          {(p) => (
            <Input
              {...p}
              size="large"
              dir="ltr"
              className="font-mono"
              required
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value);
                setSlugEdited(true);
              }}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" size="large" className="wk-auth-cta" disabled={create.isPending}>
          {create.isPending ? t("auth.newWorkspace.pending") : t("auth.newWorkspace.submit")}
        </Button>
      </form>
    </AuthLayout>
  );
}

/** Shown once the api says this account must confirm its address before it can go further. */
function VerifyFirst() {
  const t = useT();
  const session = useSession();
  const resend = useSendVerification();
  const email = session.data?.user.email ?? "";

  return (
    <AuthLayout heading={t("auth.verifyRequired.heading")} subtitle={t("auth.verifyRequired.subtitle")}>
      <p className="text-content text-secondary">{t("auth.verifyRequired.body", { email })}</p>
      {resend.isSuccess ? <Banner tone="success" title={t("auth.verifyRequired.sent")} /> : null}
      {resend.isError ? <ProblemBanner error={resend.error} /> : null}
      <Button
        variant="primary"
        size="large"
        className="wk-auth-cta"
        disabled={resend.isPending}
        onClick={() => resend.mutate()}
      >
        {resend.isPending ? t("auth.verifyRequired.pending") : t("auth.verifyRequired.resend")}
      </Button>
    </AuthLayout>
  );
}
