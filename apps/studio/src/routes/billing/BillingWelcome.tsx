import { Link, Navigate } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { WorkspaceSummary } from "@wakeel/contracts/browser";
import { Banner, Button, buttonClasses, Field, Input, Skeleton } from "@wakeel/ui";
import { fieldErrors, isCode } from "@wakeel/web/api";
import { LoaderCircle } from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { useBillingClaim, useClaimPurchase } from "../../api/billing";
import { useCreateWorkspace, usePublicPlans, useSendVerification, useSession, useWorkspaces } from "../../api/queries";
import { useLocale, useT } from "../../i18n";
import { slugFrom } from "../../lib/slug";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { ErrorState } from "../../shell/States";
import { AuthLayout } from "../auth/AuthLayout";
import { planName } from "../workspace/billing-model";
import {
  claimPollInterval,
  firstChoice,
  ownedWorkspaces,
  type WelcomeChoice,
  type WelcomePhase,
  welcomePhase,
} from "./welcome-model";

/** Where sign-in and sign-up send the buyer back to. The `checkout` id Polar adds means nothing here. */
const WELCOME = "/billing/welcome";

/**
 * `/billing/welcome` (ADR-106 amendment 9): where Polar sends someone who paid from the pricing page,
 * before they may have an account. The purchase is held by an HttpOnly cookie in this browser, so the
 * page never sees it: it asks the api where it stands and gives it to a workspace the person owns.
 * Polar's redirect proves nothing; only `GET /v1/billing/claim` moves the page on.
 */
export function BillingWelcome() {
  const session = useSession();
  if (session.isError) return <ErrorState />;
  if (session.isPending) return <Checking />;
  if (session.data === null) return <SignedOut />;
  return <Claim />;
}

/** Paid, no session yet: the next step is an account, in this browser. */
function SignedOut() {
  const t = useT();
  return (
    <AuthLayout
      heading={t("billingWelcome.signedOut.heading")}
      subtitle={t("billingWelcome.signedOut.subtitle")}
      panel="sign-up"
    >
      <div className="flex flex-col gap-4">
        <Link to="/sign-up" search={{ redirect: WELCOME }} className={`${buttonClasses("primary", "large")} w-full`}>
          {t("billingWelcome.signedOut.create")}
        </Link>
        <Link to="/sign-in" search={{ redirect: WELCOME }} className={`${buttonClasses("secondary", "large")} w-full`}>
          {t("billingWelcome.signedOut.signIn")}
        </Link>
      </div>
    </AuthLayout>
  );
}

/** The page's shape while the session or the claim is asked for. */
function Checking() {
  const t = useT();
  return (
    <AuthLayout heading={t("billingWelcome.loading.heading")} subtitle={t("billingWelcome.loading.subtitle")}>
      <div role="status" aria-busy="true" className="flex flex-col gap-4">
        <span className="sr-only">{t("billingWelcome.loading.heading")}</span>
        <Skeleton className="h-control-lg w-full" />
        <Skeleton className="h-control-lg w-full" />
      </div>
    </AuthLayout>
  );
}

function Claim() {
  const t = useT();
  const { locale } = useLocale();
  const [startedAt] = useState(() => Date.now());
  // The phase reads the time of the api's last answer, so it moves only when the api has spoken.
  const [poll, setPoll] = useState<number | false>(false);
  const claim = useBillingClaim(true, poll);
  const answeredAt = Math.max(claim.dataUpdatedAt, claim.errorUpdatedAt, startedAt);
  const phase: WelcomePhase = welcomePhase(claim.data, startedAt, answeredAt);
  useEffect(() => setPoll(claimPollInterval(phase)), [phase]);
  const plans = usePublicPlans();

  // A poll that fails keeps the last answer on screen; only a first read that fails is an error.
  if (claim.isError && claim.data === undefined) {
    return (
      <AuthLayout heading={t("billingWelcome.error.heading")} subtitle={t("billingWelcome.error.subtitle")}>
        <ProblemBanner error={claim.error} />
        <Button variant="primary" size="large" disabled={claim.isFetching} onClick={() => void claim.refetch()}>
          {t("common.retry")}
        </Button>
      </AuthLayout>
    );
  }
  const data = claim.data;
  if (data === undefined || phase === "loading") return <Checking />;
  if (data.state === "none") return <NoPurchase />;
  if (data.state === "claimed") {
    // Already given (here a moment ago, or earlier): the workspace's billing page says the rest,
    // and offers the payment's invoice as soon as Polar lists it.
    return (
      <Navigate
        to="/w/$workspaceId/settings/billing"
        params={{ workspaceId: data.workspaceId }}
        search={{ claimed: true }}
        replace
      />
    );
  }
  const name = planName(data.planKey, plans.data, locale);
  if (phase === "ready") return <ChooseWorkspace planName={name} />;
  if (phase === "late") {
    return (
      <AuthLayout heading={t("billingWelcome.late.heading")} subtitle={t("billingWelcome.late.subtitle", { name })}>
        <Banner tone="warning" title={t("billingWelcome.late.bannerTitle")}>
          {t("billingWelcome.late.bannerBody", { email: BRAND.contactEmail })}
        </Banner>
        <Button size="large" disabled={claim.isFetching} onClick={() => void claim.refetch()}>
          {t("billingWelcome.late.check")}
        </Button>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout heading={t("billingWelcome.waiting.heading")} subtitle={t("billingWelcome.waiting.subtitle", { name })}>
      <p role="status" className="flex items-center gap-4 text-body text-secondary">
        <LoaderCircle className="wk-spin size-icon shrink-0 text-tertiary" aria-hidden="true" />
        {t("billingWelcome.waiting.status")}
      </p>
    </AuthLayout>
  );
}

/** Nothing to claim in this browser: another browser, an expired cookie, or never paid. */
function NoPurchase() {
  const t = useT();
  return (
    <AuthLayout
      heading={t("billingWelcome.none.heading")}
      subtitle={t("billingWelcome.none.subtitle", { email: BRAND.contactEmail })}
    >
      <Link to="/" className={`${buttonClasses("primary", "large")} w-full`}>
        {t("billingWelcome.none.workspaces")}
      </Link>
    </AuthLayout>
  );
}

/**
 * Paid and not given to a workspace yet. Only workspaces the person owns are offered, because only an
 * owner may take on a plan (`billing.manage`, which the api checks again). With none, the page asks
 * for a new workspace's name; with several, nothing is chosen for them.
 */
function ChooseWorkspace({ planName: plan }: { planName: string }) {
  const t = useT();
  const workspaces = useWorkspaces();
  const owned = useMemo(() => ownedWorkspaces(workspaces.data ?? []), [workspaces.data]);
  const others = (workspaces.data?.length ?? 0) > owned.length;
  // `undefined` until the person picks: the first choice follows the list once it arrives.
  const [picked, setPicked] = useState<WelcomeChoice | undefined>(undefined);
  const choice = picked === undefined ? (workspaces.data === undefined ? null : firstChoice(owned)) : picked;

  const create = useCreateWorkspace();
  const claim = useClaimPurchase();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const errors = fieldErrors(create.error);
  const busy = create.isPending || claim.isPending || claim.isSuccess;
  const onlyNew = workspaces.data !== undefined && owned.length === 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (choice === null || busy) return;
    claim.reset();
    // On success the claim reads as claimed, which sends the person to the workspace's billing page.
    if (choice !== "new") {
      claim.mutate(choice);
      return;
    }
    create.mutate(
      { name, slug },
      {
        onSuccess: (w) => {
          // The new workspace joins the list chosen, so a claim that fails still points at it.
          setPicked(w.id);
          claim.mutate(w.id);
        },
      },
    );
  };

  return (
    <AuthLayout
      heading={t("billingWelcome.ready.heading", { name: plan })}
      subtitle={t(onlyNew ? "billingWelcome.ready.subtitleNew" : "billingWelcome.ready.subtitle")}
    >
      <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
        {workspaces.isError ? (
          <ProblemBanner error={workspaces.error} />
        ) : workspaces.isPending ? (
          <div role="status" aria-busy="true" className="flex flex-col gap-4">
            <span className="sr-only">{t("billingWelcome.loading.heading")}</span>
            <Skeleton className="h-control-lg w-full" />
            <Skeleton className="h-control-lg w-full" />
          </div>
        ) : onlyNew ? null : (
          <fieldset className="flex flex-col gap-4">
            <legend className="sr-only">{t("billingWelcome.ready.legend")}</legend>
            {owned.map((w) => (
              <WorkspaceOption
                key={w.id}
                workspace={w}
                checked={choice === w.id}
                disabled={busy}
                onChoose={() => setPicked(w.id)}
              />
            ))}
            <Option
              value="new"
              checked={choice === "new"}
              disabled={busy}
              onChoose={() => setPicked("new")}
              title={t("billingWelcome.ready.new")}
              detail={t("billingWelcome.ready.newHelp")}
            />
            {others ? <p className="text-small text-tertiary">{t("billingWelcome.ready.ownerOnly")}</p> : null}
          </fieldset>
        )}
        {choice === "new" ? (
          <div className="flex flex-col gap-6">
            <Field label={t("auth.newWorkspace.name")} help={t("auth.newWorkspace.nameHelp")} error={errors["name"]}>
              {(p) => (
                <Input
                  {...p}
                  size="large"
                  dir="auto"
                  required
                  disabled={busy}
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
                  disabled={busy}
                  value={slug}
                  onChange={(e) => {
                    setSlug(e.target.value);
                    setSlugEdited(true);
                  }}
                />
              )}
            </Field>
          </div>
        ) : null}
        {/* What went wrong is said next to the button that was pressed. */}
        {create.isError && Object.keys(errors).length === 0 ? <CreateProblem error={create.error} /> : null}
        {claim.isError ? <ProblemBanner error={claim.error} /> : null}
        <div className="flex flex-col gap-3">
          <Button
            type="submit"
            variant="primary"
            size="large"
            disabled={busy || choice === null || workspaces.isPending || workspaces.isError}
          >
            {busy ? t("billingWelcome.ready.starting") : t("billingWelcome.ready.start")}
          </Button>
          {choice === null && workspaces.data !== undefined ? (
            <p className="text-small text-secondary">{t("billingWelcome.ready.chooseFirst")}</p>
          ) : null}
        </div>
      </form>
    </AuthLayout>
  );
}

/**
 * A new workspace the api refused. An unconfirmed address is the likely one for a buyer who has just
 * signed up, so its fix comes with the way to get the link again.
 */
function CreateProblem({ error }: { error: unknown }) {
  const t = useT();
  const resend = useSendVerification();
  if (!isCode(error, "email_not_verified")) return <ProblemBanner error={error} />;
  return (
    <div className="flex flex-col gap-4">
      <ProblemBanner error={error} />
      {resend.isSuccess ? <Banner tone="success" title={t("auth.verifyRequired.sent")} /> : null}
      {resend.isError ? <ProblemBanner error={resend.error} /> : null}
      <Button disabled={resend.isPending || resend.isSuccess} onClick={() => resend.mutate()}>
        {resend.isPending ? t("auth.verifyRequired.pending") : t("auth.verifyRequired.resend")}
      </Button>
    </div>
  );
}

function WorkspaceOption({
  workspace,
  checked,
  disabled,
  onChoose,
}: {
  workspace: WorkspaceSummary;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
}) {
  return (
    <Option
      value={workspace.id}
      checked={checked}
      disabled={disabled}
      onChoose={onChoose}
      title={workspace.name}
      titleDir="auto"
      detail={workspace.slug}
      detailDir="ltr"
    />
  );
}

/**
 * One choice as a card: the native radio keeps the keyboard (arrow keys within the group) and the
 * screen reader's "1 of 3"; the border says which is chosen.
 */
function Option({
  value,
  checked,
  disabled,
  onChoose,
  title,
  titleDir,
  detail,
  detailDir,
}: {
  value: string;
  checked: boolean;
  disabled: boolean;
  onChoose: () => void;
  title: string;
  titleDir?: "auto";
  detail: string;
  detailDir?: "ltr";
}) {
  return (
    <label className="flex cursor-pointer items-center gap-5 rounded-md border border-hairline bg-surface px-6 py-5 transition-colors hover:border-strong has-checked:border-accent has-disabled:cursor-not-allowed has-disabled:opacity-50">
      <input
        type="radio"
        name="billing-workspace"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={onChoose}
        className="size-icon shrink-0 accent-accent"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span dir={titleDir} className="max-w-full self-start truncate text-body font-medium text-primary">
          {title}
        </span>
        <span
          dir={detailDir}
          className={`max-w-full self-start truncate text-small text-secondary ${detailDir === "ltr" ? "font-mono" : ""}`}
        >
          {detail}
        </span>
      </span>
    </label>
  );
}
