import { useNavigate } from "@tanstack/react-router";
import { Banner, Button, Field, Input } from "@wakeel/ui";
import { type FormEvent, useEffect, useState } from "react";
import { ApiError, fieldErrors } from "../../api/client";
import { useCreateWorkspace, useSendVerification, useSession } from "../../api/queries";
import { useT } from "../../i18n";
import { slugFrom } from "../../lib/slug";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "./AuthLayout";
import { BackToSignIn } from "./BackToSignIn";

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
  // Clearing the failure is what brings the form back: the api decides again on the next attempt.
  if (needsVerification) return <VerifyFirst onConfirmed={create.reset} />;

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

/**
 * Shown once the api says this account must confirm its address before it can go further.
 *
 * The link is usually opened on a different device from the one looking at this screen, and
 * nothing pushes that news back here. So this screen watches: it re-reads the session on a short
 * interval and when the tab regains focus, and the moment the address comes back confirmed it
 * clears the failure that put it here and lets the form return. Before this it sat unchanged,
 * offering to send a link that had already been used.
 */
function VerifyFirst({ onConfirmed }: { onConfirmed: () => void }) {
  const t = useT();
  const session = useSession({ watch: true });
  const resend = useSendVerification();
  const email = session.data?.user.email ?? "";
  const confirmed = session.data?.user.emailVerified === true;

  useEffect(() => {
    if (confirmed) onConfirmed();
  }, [confirmed, onConfirmed]);

  /*
   * Already confirmed, which the api answers with its own code rather than a failure. Reported as
   * the good news it is, and the watcher above is on its way to moving the person along.
   */
  const alreadyDone = resend.error instanceof ApiError && resend.error.problem.code === "email_already_verified";
  const done = confirmed || alreadyDone;

  return (
    <AuthLayout
      heading={t("auth.verifyRequired.heading")}
      subtitle={t("auth.verifyRequired.subtitle")}
      backAction={<BackToSignIn />}
    >
      <p className="text-content text-secondary">{t("auth.verifyRequired.body", { email })}</p>
      {done ? <Banner tone="success" title={t("auth.verifyRequired.confirmed")} /> : null}
      {!done && resend.isSuccess ? <Banner tone="success" title={t("auth.verifyRequired.sent")} /> : null}
      {!done && resend.isError ? <ProblemBanner error={resend.error} /> : null}
      <Button
        variant="primary"
        size="large"
        className="wk-auth-cta"
        disabled={resend.isPending || done}
        onClick={() => resend.mutate()}
      >
        {resend.isPending ? t("auth.verifyRequired.pending") : t("auth.verifyRequired.resend")}
      </Button>
      {/*
        Says why the screen may change on its own, so it does not look like something went wrong.
        Polite, because it is a standing explanation rather than news.
      */}
      {done ? null : (
        <p className="text-body text-secondary" aria-live="polite">
          {t("auth.verifyRequired.watching")}
        </p>
      )}
    </AuthLayout>
  );
}
