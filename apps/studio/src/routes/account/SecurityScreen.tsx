import { CheckCircle, Copy, ShieldCheck } from "@phosphor-icons/react";
import { useNavigate } from "@tanstack/react-router";
import { Banner, Button, Field, Input, Skeleton } from "@wakeel/ui";
import { type FormEvent, useMemo, useState } from "react";
import { encode } from "uqr";
import { ApiError } from "../../api/client";
import { useConfirmTwoFactor, useSignOut, useStartTwoFactor, useTwoFactorStatus } from "../../api/queries";
import { useProblemText, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import { AuthLayout } from "../auth/AuthLayout";
import { SignOutOtherDevices, TurnOffTwoStep } from "./SecurityActions";

/** Where the Back Office lives (ADR-078 §10): the same origin, so the session carries over. */
const BACK_OFFICE = "/admin/";
const HERE = "/account/security";

const codeOf = (e: unknown) => (e instanceof ApiError ? e.problem.code : undefined);

/** The QR's dark modules as one SVG path: a unit square per module, no injected markup. */
export function qrPath(value: string): { size: number; d: string } {
  const qr = encode(value, { border: 2 });
  let d = "";
  qr.data.forEach((row, y) => {
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`;
    });
  });
  return { size: qr.size, d };
}

/** The secret's QR, drawn locally: the secret never goes to an image service. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { size, d } = useMemo(() => qrPath(value), [value]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="wk-qr" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="var(--qr-light)" />
      <path d={d} fill="var(--qr-dark)" />
    </svg>
  );
}

/** The plain secret from an `otpauth://` URI, grouped in fours so it can be typed into an app. */
export function manualKey(totpUri: string): string {
  const secret = new URL(totpUri).searchParams.get("secret") ?? "";
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

/**
 * Account security (ADR-078 §3): set up two-step verification, which the Back Office requires of
 * every administrator. Works for accounts made with Google, which have no password: the server
 * then asks for a sign-in from the last ten minutes, and "Sign in again" gets one. Turning it off and
 * signing out other devices sit below (ADR-099 §5).
 */
export function SecurityScreen() {
  const t = useT();
  const say = useProblemText();
  const navigate = useNavigate();
  const status = useTwoFactorStatus();
  const start = useStartTwoFactor();
  const confirm = useConfirmTwoFactor();
  const signOut = useSignOut();
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [done, setDone] = useState(false);
  const [turnedOff, setTurnedOff] = useState(false);

  const enrolment = start.data;
  const stale = codeOf(start.error) === "recent_sign_in_required";

  const begin = (e?: FormEvent) => {
    e?.preventDefault();
    start.mutate(needsPassword ? { password } : {}, {
      onError: (err) => {
        // The account has a password after all: ask for it, without showing the first refusal.
        if (codeOf(err) === "invalid_credentials" && !needsPassword) {
          setNeedsPassword(true);
          start.reset();
        }
      },
    });
  };

  const finish = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = code.replace(/\s/g, "");
    if (trimmed === "") return;
    confirm.mutate({ code: trimmed }, { onSuccess: () => setDone(true) });
  };

  const signInAgain = () =>
    signOut.mutate(undefined, {
      onSettled: () => void navigate({ to: "/sign-in", search: { redirect: HERE }, replace: true }),
    });

  const backToStudio = (
    <a href="/" className="text-body font-medium text-accent-text hover:underline">
      {t("security.back")}
    </a>
  );

  const enabled = done || status.data?.enabled === true;

  return (
    <AuthLayout heading={t("security.heading")} subtitle={t("security.subtitle")} backAction={backToStudio}>
      {status.isPending ? (
        <div className="flex flex-col gap-4" aria-hidden="true">
          <Skeleton className="h-6 w-full" />
          <Skeleton className="h-control-lg w-full" />
        </div>
      ) : status.isError ? (
        <ProblemBanner error={status.error} />
      ) : enabled ? (
        <div className="flex flex-col gap-6">
          <Banner tone="success" title={t("security.onTitle")}>
            <span className="flex items-start gap-3">
              <CheckCircle className="size-icon shrink-0" weight="fill" aria-hidden="true" />
              {t("security.onBody")}
            </span>
          </Banner>
          <a href={BACK_OFFICE} className="wk-security-primary">
            <ShieldCheck className="size-icon-lg" weight="fill" aria-hidden="true" />
            {t("security.openBackOffice")}
          </a>
          <TurnOffTwoStep
            onSignInAgain={signInAgain}
            onDone={() => {
              setDone(false);
              start.reset();
              setTurnedOff(true);
            }}
          />
        </div>
      ) : !enrolment ? (
        <form className="flex flex-col gap-6" onSubmit={begin} noValidate>
          {turnedOff ? <Banner tone="success" title={t("securityExtras.offDone")} /> : null}
          <p className="text-body text-secondary">{t("security.offBody")}</p>
          {stale ? (
            <Banner tone="warning" title={start.error instanceof ApiError ? say(start.error.problem).title : ""}>
              <div className="flex flex-col gap-4">
                <span>{start.error instanceof ApiError ? say(start.error.problem).fix : ""}</span>
                <Button type="button" onClick={signInAgain} disabled={signOut.isPending}>
                  {t("security.signInAgain")}
                </Button>
              </div>
            </Banner>
          ) : start.isError ? (
            <ProblemBanner error={start.error} />
          ) : null}
          {needsPassword ? (
            <Field label={t("security.passwordLabel")} help={t("security.passwordHelp")}>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  size="large"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              )}
            </Field>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            size="large"
            disabled={start.isPending || (needsPassword && password === "")}
          >
            {start.isPending ? t("security.starting") : t("security.start")}
          </Button>
        </form>
      ) : (
        <form className="flex flex-col gap-7" onSubmit={finish} noValidate>
          <section className="flex flex-col gap-4">
            <p className="text-body text-primary">{t("security.step1")}</p>
            <div className="wk-qr-frame">
              <QrCode value={enrolment.totpUri} label={t("security.qrLabel")} />
            </div>
            <details className="text-small text-secondary">
              <summary className="cursor-pointer">{t("security.manual")}</summary>
              <code className="wk-security-key" dir="ltr">
                {manualKey(enrolment.totpUri)}
              </code>
            </details>
          </section>
          <section className="flex flex-col gap-4">
            <p className="text-body text-primary">{t("security.step2")}</p>
            <ol className="wk-recovery-codes" dir="ltr">
              {enrolment.backupCodes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            <Button
              type="button"
              icon={<Copy className="size-icon" />}
              onClick={() =>
                void navigator.clipboard.writeText(enrolment.backupCodes.join("\n")).then(() => setCopied(true))
              }
            >
              {copied ? t("security.copied") : t("security.copyCodes")}
            </Button>
          </section>
          <section className="flex flex-col gap-4">
            {confirm.isError ? <ProblemBanner error={confirm.error} /> : null}
            <Field label={t("security.step3")}>
              {(p) => (
                <Input
                  {...p}
                  size="large"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  dir="ltr"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" variant="primary" size="large" disabled={confirm.isPending || code.trim() === ""}>
              {confirm.isPending ? t("security.confirming") : t("security.confirm")}
            </Button>
          </section>
        </form>
      )}
      {status.isSuccess ? <SignOutOtherDevices /> : null}
    </AuthLayout>
  );
}
