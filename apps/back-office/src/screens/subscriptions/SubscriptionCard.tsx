import { type AdminPlan, type PlanInterval, type Subscription, subscriptionPhase } from "@wakeel/contracts/browser";
import { Banner, Button, Card, Dialog, Field, Input, Select, Textarea } from "@wakeel/ui";
import { CreditCard } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type SubscriptionAction, useCreateSubscription, useSubscriptionAction } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { ErrorState } from "../../shell/States";
import { PlanPicker } from "../plans/PlanPicker";
import { StateBadge, usePeriodLine, usePlanLabel } from "./parts";

/**
 * A workspace's subscription and the actions that change it (ADR-098 §4).
 *
 * Every action opens a dialog that says what it will do in its own words and asks why; the reason
 * goes to the audit log with the change. Suspending says plainly that the workspace's agents stop
 * answering and that nothing is deleted, because that is what an operator needs to know first.
 */

type Mode = "create" | SubscriptionAction;

const COPY: Record<Mode, { title: MessageKey; body: MessageKey; confirm: MessageKey; danger?: boolean }> = {
  create: { title: "subs.createTitle", body: "subs.createBody", confirm: "subs.create" },
  plan: { title: "subs.planTitle", body: "subs.planBody", confirm: "subs.changePlan" },
  extend: { title: "subs.extendTitle", body: "subs.extendBody", confirm: "subs.extend" },
  suspend: { title: "subs.suspendTitle", body: "subs.suspendBody", confirm: "subs.suspend", danger: true },
  resume: { title: "subs.resumeTitle", body: "subs.resumeBody", confirm: "subs.resume" },
  cancel: { title: "subs.cancelTitle", body: "subs.cancelBody", confirm: "subs.cancel", danger: true },
};

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

export function SubscriptionCard({
  workspaceId,
  subscription,
  canWrite,
}: {
  workspaceId: string;
  subscription: Subscription | null;
  canWrite: boolean;
}) {
  const t = useT();
  const { formatDate } = useLocale();
  const planLabel = usePlanLabel();
  const periodLine = usePeriodLine();
  const [mode, setMode] = useState<Mode | null>(null);
  const date = (d: Date) => formatDate(d, { dateStyle: "medium" });

  const actions = (() => {
    if (!canWrite) return null;
    if (subscription === null)
      return (
        <Button type="button" variant="primary" onClick={() => setMode("create")}>
          {t("subs.create")}
        </Button>
      );
    return (
      <div className="flex flex-wrap gap-3">
        <Button type="button" variant="secondary" onClick={() => setMode("plan")}>
          {t("subs.changePlan")}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setMode("extend")}>
          {t("subs.extend")}
        </Button>
        {subscription.status === "suspended" ? (
          <Button type="button" variant="secondary" onClick={() => setMode("resume")}>
            {t("subs.resume")}
          </Button>
        ) : (
          <Button type="button" variant="danger" onClick={() => setMode("suspend")}>
            {t("subs.suspend")}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => setMode("cancel")}>
          {t("subs.cancel")}
        </Button>
      </div>
    );
  })();

  return (
    <Card title={t("subs.subscription")} icon={<CreditCard />} actions={actions}>
      {subscription === null ? (
        <p className="text-body text-secondary">{t("subs.noSubscription")}</p>
      ) : (
        <dl className="grid grid-cols-3 gap-6">
          <Fact label={t("subs.plan")}>{planLabel(subscription.planKey, subscription.planVersion)}</Fact>
          <Fact label={t("subs.state")}>
            <StateBadge state={subscriptionPhase(subscription, new Date())} />
          </Fact>
          <Fact label={t("subs.interval")}>
            {t(subscription.interval === "annual" ? "subs.annual" : "subs.monthly")}
          </Fact>
          <Fact label={t("subs.period")}>
            <span className="tabular-nums">
              {t("subs.periodRange", {
                start: date(subscription.currentPeriodStart),
                end: date(subscription.currentPeriodEnd),
              })}
            </span>
          </Fact>
          <Fact label={t("subs.payment")}>
            {t(subscription.provider === "polar" ? "subs.paidPolar" : "subs.setByAdmin")}
          </Fact>
          <Fact label={t("subs.next")}>
            <span className="tabular-nums">{periodLine(subscription)}</span>
          </Fact>
          {subscription.suspendedReason === null ? null : (
            <div className="col-span-3">
              <Fact label={t("subs.suspendedWhy")}>
                <span dir="auto">{subscription.suspendedReason}</span>
              </Fact>
            </div>
          )}
        </dl>
      )}
      {/* The admin actions change Wakeelk's record only; Polar keeps charging until the customer
          changes the subscription in Polar's portal. An operator must know that before pressing. */}
      {subscription?.provider === "polar" && subscription.status !== "cancelled" && canWrite ? (
        <Banner tone="info" title={t("subs.polarNoteTitle")}>
          {t("subs.polarNote")}
        </Banner>
      ) : null}
      {mode === null ? null : (
        <SubscriptionDialog
          mode={mode}
          workspaceId={workspaceId}
          subscription={subscription}
          onClose={() => setMode(null)}
        />
      )}
    </Card>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-secondary">{label}</dt>
      <dd className="text-body font-medium text-primary">{children}</dd>
    </div>
  );
}

function SubscriptionDialog({
  mode,
  workspaceId,
  subscription,
  onClose,
}: {
  mode: Mode;
  workspaceId: string;
  subscription: Subscription | null;
  onClose: () => void;
}) {
  const t = useT();
  const create = useCreateSubscription();
  const act = useSubscriptionAction();
  const [plan, setPlan] = useState<AdminPlan | undefined>();
  const [interval, setBilling] = useState<PlanInterval>("monthly");
  const [periodEnd, setPeriodEnd] = useState(inDays(30));
  const [days, setDays] = useState("30");
  const [reason, setReason] = useState("");
  const copy = COPY[mode];
  const pending = create.isPending || act.isPending;
  const failure = create.error ?? act.error;

  const ready =
    reason.trim().length >= 8 &&
    (mode !== "create" || (plan !== undefined && periodEnd !== "")) &&
    (mode !== "plan" || plan !== undefined) &&
    (mode !== "extend" || /^\d{1,3}$/.test(days));

  const submit = () => {
    const done = { onSuccess: onClose };
    if (mode === "create" && plan !== undefined) {
      create.mutate(
        {
          workspaceId,
          planKey: plan.key,
          interval,
          // The end of the chosen day in UTC, so "ends on 13 January" includes 13 January.
          periodEnd: new Date(`${periodEnd}T23:59:59Z`),
          reason: reason.trim(),
        },
        done,
      );
      return;
    }
    if (subscription === null || mode === "create") return;
    act.mutate(
      {
        workspaceId,
        action: mode,
        subscription,
        body: {
          reason: reason.trim(),
          ...(mode === "plan" && plan ? { planKey: plan.key } : {}),
          ...(mode === "extend" ? { days: Number(days) } : {}),
        },
      },
      done,
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t(copy.title)}
      description={t(copy.body)}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("state.cancel")}
          </Button>
          <Button
            type="button"
            variant={copy.danger ? "danger" : "primary"}
            disabled={pending || !ready}
            onClick={submit}
          >
            {t(copy.confirm)}
          </Button>
        </>
      }
    >
      {failure ? <ErrorState error={failure} /> : null}
      {mode === "create" || mode === "plan" ? (
        <PlanPicker
          value={plan?.key ?? ""}
          onChange={setPlan}
          help={mode === "plan" ? t("subs.planHelp") : undefined}
        />
      ) : null}
      {mode === "create" ? (
        <>
          <Field label={t("subs.interval")}>
            {(p) => (
              <Select {...p} value={interval} onChange={(e) => setBilling(e.target.value as PlanInterval)}>
                <option value="monthly">{t("subs.monthly")}</option>
                <option value="annual">{t("subs.annual")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("subs.periodEnd")} help={t("subs.periodEndHelp")}>
            {(p) => <Input {...p} type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />}
          </Field>
        </>
      ) : null}
      {mode === "extend" ? (
        <Field label={t("subs.days")} help={t("subs.daysHelp")}>
          {(p) => <Input {...p} inputMode="numeric" dir="ltr" value={days} onChange={(e) => setDays(e.target.value)} />}
        </Field>
      ) : null}
      <Field label={t("subs.reason")} help={t("plans.reasonHelp")}>
        {(p) => <Textarea {...p} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
