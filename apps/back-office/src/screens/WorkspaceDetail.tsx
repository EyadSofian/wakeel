import { Link } from "@tanstack/react-router";
import type { AdminPlan } from "@wakeel/contracts/browser";
import { Button, Dialog, Field, Input, StatCard, Table, Td, THead, Th, Tr, WidgetGrid } from "@wakeel/ui";
import { FlaskConical, Tags } from "lucide-react";
import { useState } from "react";
import {
  useActivateTrial,
  useExtendTrial,
  useGrantEntitlement,
  useMe,
  useRevokeEntitlement,
  useTerminateTrial,
  useWorkspace,
} from "../api/queries";
import { type MessageKey, useLocale, useT } from "../i18n";
import { Empty, ErrorState, Loading, ScreenHeader } from "../shell/States";
import { PlanPicker } from "./plans/PlanPicker";
import { usePlanLabel } from "./subscriptions/parts";
import { SubscriptionCard } from "./subscriptions/SubscriptionCard";
import { TRIAL_STATUS_KEY } from "./Workspaces";

/**
 * One workspace: what it is entitled to, by what, and the actions that change that.
 *
 * Every action here is destructive or grants paid capability, so every one of them asks first and
 * says what will happen in the dialog's own words. "End now" says the members keep their access
 * and nothing is deleted, because the thing an operator fears about that button is the thing they
 * should be told before pressing it.
 *
 * The buttons are rendered only when the role allows them, which is a courtesy and not a control:
 * the server re-checks each permission, so a button forced into the DOM would still be refused.
 */

const SOURCE_KEY: Record<string, MessageKey> = {
  grant: "workspace.source.grant",
  subscription: "workspace.source.subscription",
  trial: "workspace.source.trial",
  plan: "workspace.source.plan",
  none: "workspace.source.none",
};

export function WorkspaceDetail({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const { formatDate } = useLocale();
  const me = useMe();
  const state = useWorkspace(workspaceId);

  const activate = useActivateTrial();
  const extend = useExtendTrial();
  const terminate = useTerminateTrial();
  const grant = useGrantEntitlement();
  const revoke = useRevokeEntitlement();

  const [dialog, setDialog] = useState<"activate" | "extend" | "terminate" | "grant" | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  // ADR-098: chosen from the plans on sale, never typed. The old free-text default was "standard",
  // which is not a plan and entitled nothing.
  const [plan, setPlan] = useState<AdminPlan | undefined>();
  const planLabel = usePlanLabel();
  const [hours, setHours] = useState("24");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  const can = (p: string) => (me.data?.permissions ?? []).includes(p as never);
  const close = () => {
    setDialog(null);
    setRevoking(null);
    setReason("");
  };

  if (state.isPending || me.isPending) return <Loading />;
  if (state.isError) return <ErrorState error={state.error} onRetry={() => void state.refetch()} />;

  const { entitlement, trial, grants, subscription } = state.data;
  const liveGrants = grants.filter((g) => g.revokedAt === null);
  const busy = activate.isPending || extend.isPending || terminate.isPending || grant.isPending || revoke.isPending;
  // The most recent failure from any action, shown once above the actions rather than per button.
  const failure = activate.error ?? extend.error ?? terminate.error ?? grant.error ?? revoke.error;

  return (
    <>
      <ScreenHeader
        crumbs={[
          <Link key="workspaces" to="/workspaces">
            {t("workspace.back")}
          </Link>,
        ]}
        title={t("workspace.title")}
        subtitle={t("workspace.idLabel", { id: workspaceId })}
      />

      <WidgetGrid>
        <StatCard
          icon={<Tags />}
          tone="ink"
          value={entitlement.planKey === "free" ? t("workspace.noPlan") : planLabel(entitlement.planKey)}
          caption={t("workspace.entitlement")}
          trend={{
            label: `${t("workspace.entitlementSource")}: ${t(SOURCE_KEY[entitlement.source] ?? "workspace.source.none")}`,
            good: null,
          }}
        />
        {trial === null ? null : (
          <StatCard
            icon={<FlaskConical />}
            value={t(TRIAL_STATUS_KEY[trial.status] ?? "trial.status.expired")}
            caption={t("workspace.trialStatus")}
            trend={{
              label: [
                t("workspace.trialEnds", {
                  when: formatDate(new Date(trial.endsAt), { dateStyle: "medium", timeStyle: "short" }),
                }),
                trial.extensionCount > 0
                  ? t("workspace.trialExtended", {
                      count: trial.extensionCount,
                      hours: Math.round(trial.extendedSeconds / 3600),
                    })
                  : "",
              ]
                .filter(Boolean)
                .join(" · "),
              good: null,
            }}
          />
        )}
      </WidgetGrid>

      <SubscriptionCard workspaceId={workspaceId} subscription={subscription} canWrite={can("subscriptions.write")} />

      {failure === null || failure === undefined ? null : <ErrorState error={failure} />}

      <div className="flex flex-wrap items-center gap-3">
        {trial === null || trial.status !== "active" ? (
          can("trials.activate") ? (
            <Button type="button" variant="primary" disabled={busy} onClick={() => setDialog("activate")}>
              {t("trial.activate")}
            </Button>
          ) : null
        ) : (
          <>
            {can("trials.extend") ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => setDialog("extend")}>
                {t("trial.extend")}
              </Button>
            ) : null}
            {can("trials.terminate") ? (
              <Button type="button" variant="danger" disabled={busy} onClick={() => setDialog("terminate")}>
                {t("trial.terminate")}
              </Button>
            ) : null}
          </>
        )}
        {can("subscriptions.grant") ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => setDialog("grant")}>
            {t("subs.grant")}
          </Button>
        ) : null}
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-heading font-semibold">
          {t("subs.grants")}
          {liveGrants.length > 0 ? <span className="text-body text-secondary"> ({liveGrants.length})</span> : null}
        </h2>
        <p className="text-micro text-tertiary" dir="auto">
          {t("subs.notBilling")}
        </p>
        {grants.length === 0 ? (
          <Empty />
        ) : (
          <Table label={t("subs.grants")}>
            <THead>
              <Tr>
                <Th>{t("workspaces.plan")}</Th>
                <Th>{t("subs.grantReason")}</Th>
                <Th>{t("subs.granted")}</Th>
                <Th>{t("subs.expires")}</Th>
                <Th>
                  <span className="sr-only">{t("subs.revoke")}</span>
                </Th>
              </Tr>
            </THead>
            <tbody>
              {grants.map((g) => (
                <Tr key={g.id}>
                  <Td dir="auto">{planLabel(g.planKey, g.planVersion)}</Td>
                  <Td dir="auto">{g.reason}</Td>
                  <Td className="tabular-nums">{formatDate(new Date(g.grantedAt), { dateStyle: "medium" })}</Td>
                  <Td className="tabular-nums">
                    {g.revokedAt !== null
                      ? `${t("subs.revoked")} ${formatDate(new Date(g.revokedAt), { dateStyle: "medium" })}`
                      : g.expiresAt === null
                        ? t("subs.never")
                        : formatDate(new Date(g.expiresAt), { dateStyle: "medium" })}
                  </Td>
                  <Td>
                    {g.revokedAt === null && can("subscriptions.revoke") ? (
                      <Button type="button" variant="ghost" disabled={busy} onClick={() => setRevoking(g.id)}>
                        {t("subs.revoke")}
                      </Button>
                    ) : null}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      {/* ---- confirmations ---- */}

      <Dialog
        open={dialog === "activate"}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("trial.activateTitle")}
        description={t("trial.activateBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || plan === undefined}
              onClick={() => plan && activate.mutate({ workspaceId, planKey: plan.key }, { onSuccess: close })}
            >
              {t("trial.activate")}
            </Button>
          </>
        }
      >
        <PlanPicker value={plan?.key ?? ""} onChange={setPlan} label={t("trial.plan")} />
      </Dialog>

      <Dialog
        open={dialog === "extend"}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("trial.extendTitle")}
        description={t("trial.extendBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || Number(hours) < 1}
              onClick={() => extend.mutate({ workspaceId, hours: Number(hours) }, { onSuccess: close })}
            >
              {t("trial.extend")}
            </Button>
          </>
        }
      >
        <Field label={t("trial.hours")}>
          {(p) => (
            <Input
              {...p}
              type="number"
              min={1}
              max={14 * 24}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          )}
        </Field>
      </Dialog>

      <Dialog
        open={dialog === "terminate"}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("trial.terminateTitle")}
        description={t("trial.terminateBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy || reason.trim().length < 8}
              onClick={() => terminate.mutate({ workspaceId, reason: reason.trim() }, { onSuccess: close })}
            >
              {t("trial.terminate")}
            </Button>
          </>
        }
      >
        <Field label={t("trial.reason")} help={t("trial.reasonHelp")}>
          {(p) => <Input {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>

      <Dialog
        open={dialog === "grant"}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("subs.grantTitle")}
        description={t("subs.grantBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={busy || reason.trim().length < 8 || plan === undefined}
              onClick={() =>
                plan &&
                grant.mutate(
                  {
                    workspaceId,
                    planKey: plan.key,
                    planVersion: plan.version,
                    reason: reason.trim(),
                    ...(expiresAt === "" ? {} : { expiresAt: new Date(expiresAt).toISOString() }),
                  },
                  { onSuccess: close },
                )
              }
            >
              {t("subs.grant")}
            </Button>
          </>
        }
      >
        <PlanPicker value={plan?.key ?? ""} onChange={setPlan} label={t("trial.plan")} />
        <Field label={t("subs.grantReason")} help={t("subs.grantReasonHelp")}>
          {(p) => <Input {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <Field label={t("subs.grantExpires")} help={t("subs.grantExpiresHelp")}>
          {(p) => <Input {...p} type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />}
        </Field>
        {expiresAt === "" ? (
          <p className="text-micro text-secondary" dir="auto">
            {t("subs.openEndedWarning")}
          </p>
        ) : null}
      </Dialog>

      <Dialog
        open={revoking !== null}
        onOpenChange={(o) => (o ? undefined : close())}
        title={t("subs.revokeTitle")}
        description={t("subs.revokeBody")}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={close}>
              {t("state.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => {
                if (revoking !== null) revoke.mutate({ workspaceId, grantId: revoking }, { onSuccess: close });
              }}
            >
              {t("subs.revoke")}
            </Button>
          </>
        }
      >
        <p className="text-body text-secondary">{revoking}</p>
      </Dialog>
    </>
  );
}
