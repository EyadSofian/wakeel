import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { BRAND } from "@wakeel/config/brand";
import type { BillingOrder, PlanInterval, PublicPlan, WorkspaceBilling } from "@wakeel/contracts/browser";
import {
  Badge,
  Banner,
  Button,
  buttonClasses,
  Card,
  EmptyCard,
  EmptyState,
  SEGMENT_ITEM,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  type Tone,
  Tr,
} from "@wakeel/ui";
import { Bot, Building2, Check, CreditCard, Download, type LucideIcon, Receipt, Rocket } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { UsageRows } from "../../agents/home/PlanCards";
import { useBilling, useBillingCheckout, useBillingOrders, useBillingPortal, useOrderInvoice } from "../../api/billing";
import { keys, useMembers, usePublicPlans, useQuota, useWorkspace } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { ProblemBanner } from "../../shell/ProblemBanner";
import {
  buyingPaused,
  CHECKOUT_POLL_MS,
  CHECKOUT_WAIT_MS,
  canCheckout,
  checkoutPhase,
  checkoutPollInterval,
  type DemoLeft,
  demoLeft,
  type FreshInvoice,
  formatMoney,
  freshInvoice,
  type OrderStatus,
  orderStatus,
  type PeriodLine,
  type PlanState,
  periodLine,
  planName,
  planState,
  priceView,
  shownDemo,
  showsPayments,
} from "./billing-model";
import { SetCard } from "./parts";
import { SettingsLayout } from "./SettingsLayout";

type Subscription = NonNullable<WorkspaceBilling["subscription"]>;

/** The badge beside the plan's name: whether it is paid for and whether it goes on. */
const STATE: Record<PlanState, { label: MessageKey; tone?: Tone }> = {
  active: { label: "billing.status.active", tone: "success" },
  cancels: { label: "billing.status.cancels", tone: "warning" },
  ended: { label: "billing.status.ended" },
  suspended: { label: "billing.status.suspended", tone: "warning" },
};

const PERIOD: Record<PeriodLine, MessageKey> = {
  renews: "billing.period.renews",
  ends: "billing.period.ends",
  ended: "billing.period.ended",
  runsUntil: "billing.period.runsUntil",
};

const INTERVALS: { id: PlanInterval; label: MessageKey }[] = [
  { id: "monthly", label: "billing.period.monthly" },
  { id: "annual", label: "billing.period.annual" },
];

const TIER: Record<PublicPlan["capabilities"]["modelTier"], MessageKey> = {
  standard: "agentsHome.plan.tier.standard",
  advanced: "agentsHome.plan.tier.advanced",
  premium: "agentsHome.plan.tier.premium",
};

const ORDER_STATUS: Record<OrderStatus, { label: MessageKey; tone?: Tone }> = {
  paid: { label: "billing.payments.status.paid", tone: "success" },
  refunded: { label: "billing.payments.status.refunded" },
  partiallyRefunded: { label: "billing.payments.status.partiallyRefunded" },
  pending: { label: "billing.payments.status.pending", tone: "warning" },
};

/** A plan's icon, by the models it opens, so the three read apart before their names do. */
const TIER_ICON: Record<PublicPlan["capabilities"]["modelTier"], LucideIcon> = {
  standard: Bot,
  advanced: Rocket,
  premium: Building2,
};

/**
 * Settings → Billing (ADR-106): what the workspace pays for, and the way to pay. Any member reads
 * it; only an owner (`billing.manage`) opens Polar's checkout or customer portal, and the api
 * enforces that. A workspace already paying through Polar changes its plan in the portal: the api
 * refuses a second checkout, so no buy button is shown then.
 *
 * Polar sends the buyer back with `?checkout=`, and `/billing/welcome` sends a pay-first buyer here
 * with `?claimed=true` once the purchase is the workspace's. Neither proves anything, so the screen
 * asks the api again every few seconds until the subscription is Polar's, for a minute at most, and
 * says which; then it offers the new payment's invoice as soon as Polar lists the order.
 */
export function Billing({ workspaceId }: { workspaceId: string }) {
  const { locale } = useLocale();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = useSearch({ from: "/w/$workspaceId/settings/billing" });
  const [returned] = useState(() => search.checkout !== undefined || search.claimed === true);
  const [startedAt] = useState(() => Date.now());

  const workspace = useWorkspace(workspaceId);
  const canManage = workspace.data?.permissions.includes("billing.manage") ?? false;
  const canReadPayments = workspace.data?.permissions.includes("workspace.update") ?? false;
  const plans = usePublicPlans();

  // The phase reads the time of the api's last answer, so it moves only when the api has spoken.
  const [poll, setPoll] = useState<number | false>(false);
  const billing = useBilling(workspaceId, poll);
  const answeredAt = Math.max(billing.dataUpdatedAt, billing.errorUpdatedAt, startedAt);
  const phase = checkoutPhase(billing.data, returned, startedAt, answeredAt);
  useEffect(() => setPoll(checkoutPollInterval(phase)), [phase]);

  // Once the api has answered either way, the address no longer carries the checkout.
  useEffect(() => {
    if ((phase === "done" || phase === "late") && (search.checkout !== undefined || search.claimed !== undefined)) {
      void navigate({ to: "/w/$workspaceId/settings/billing", params: { workspaceId }, search: {}, replace: true });
    }
  }, [phase, search.checkout, search.claimed, navigate, workspaceId]);
  useEffect(() => {
    if (phase === "done") void qc.invalidateQueries({ queryKey: keys.quota(workspaceId) });
  }, [phase, qc, workspaceId]);

  const checkout = useBillingCheckout(workspaceId);
  const portal = useBillingPortal(workspaceId);
  // Coming back from Polar with the browser's back button restores this page as it was left.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      checkout.reset();
      portal.reset();
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, [checkout.reset, portal.reset]);

  const subscription = billing.data?.subscription ?? null;
  const name = (key: string) => planName(key, plans.data, locale);
  const demo = shownDemo(billing.data, Date.now());

  // The payment just made, for its invoice: only after a confirmed return, and only for those who
  // may read payments. Polar can list the order a little after the subscription, so the list is
  // asked again every few seconds until it shows, for a minute at most.
  const paid = phase === "done" && showsPayments(billing.data, canReadPayments);
  const [invoicePoll, setInvoicePoll] = useState<number | false>(false);
  const orders = useBillingOrders(workspaceId, paid, invoicePoll);
  const fresh = paid ? freshInvoice(orders.data, Date.now()) : null;
  const waitingForOrder = fresh?.kind === "soon" && orders.dataUpdatedAt - startedAt < CHECKOUT_WAIT_MS;
  useEffect(() => setInvoicePoll(waitingForOrder ? CHECKOUT_POLL_MS : false), [waitingForOrder]);

  return (
    <SettingsLayout workspaceId={workspaceId} tab="billing">
      <div className="flex flex-col gap-7">
        <CheckoutNotice
          phase={phase}
          planName={subscription ? name(subscription.planKey) : ""}
          workspaceId={workspaceId}
          invoice={fresh}
        />
        {billing.isError ? (
          <ProblemBanner error={billing.error} />
        ) : billing.isPending ? (
          <BillingSkeleton />
        ) : (
          <>
            <CurrentPlan
              workspaceId={workspaceId}
              subscription={subscription}
              name={subscription ? name(subscription.planKey) : ""}
              demo={demo === null ? null : { name: name(demo.planKey), endsAt: demo.endsAt }}
              canManage={canManage}
              canChoose={billing.data.configured && (plans.data?.length ?? 0) > 0 && !buyingPaused(phase)}
              portalBusy={portal.isPending || portal.isSuccess}
              onManage={() => portal.mutate()}
            />
            {portal.isError ? <ProblemBanner error={portal.error} /> : null}
            {showsPayments(billing.data, canReadPayments) ? <Payments workspaceId={workspaceId} /> : null}
            {canCheckout(billing.data) ? (
              <Plans
                workspaceId={workspaceId}
                billing={billing.data}
                plans={plans}
                canManage={canManage}
                // Back from Polar and not confirmed yet: a second payment would charge twice.
                locked={buyingPaused(phase)}
                busyKey={checkout.isPending || checkout.isSuccess ? (checkout.variables?.planKey ?? null) : null}
                failed={
                  checkout.isError && checkout.variables
                    ? { planKey: checkout.variables.planKey, error: checkout.error }
                    : null
                }
                onChoose={(planKey, chosen) => checkout.mutate({ planKey, interval: chosen })}
              />
            ) : null}
          </>
        )}
      </div>
    </SettingsLayout>
  );
}

/** The screen's shape while the api answers: the current plan card and three plan cards. */
function BillingSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-7">
      <span className="sr-only">{t("billing.loading")}</span>
      <Card title={t("billing.current.title")} icon={<CreditCard />}>
        <div className="flex flex-col gap-4" aria-hidden="true">
          <Skeleton className="h-6 w-12" />
          <Skeleton className="h-4 w-widget-min" />
        </div>
      </Card>
      <PlanSkeletons />
    </div>
  );
}

function PlanSkeletons() {
  return (
    <div className="wk-plans" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <div className="flex flex-col gap-5">
            <Skeleton className="h-6 w-11" />
            <Skeleton className="h-8 w-12" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
          </div>
        </Card>
      ))}
    </div>
  );
}

/**
 * What the screen knows after Polar sent the buyer back: still waiting, paid, or not yet. Once paid,
 * the new payment's invoice is one click away, so the buyer leaves with proof of what they paid. The
 * invoice is Polar's: Polar is the seller, and its terms (§10.1) bar Wakeelk from issuing its own.
 */
function CheckoutNotice({
  phase,
  planName: plan,
  workspaceId,
  invoice,
}: {
  phase: ReturnType<typeof checkoutPhase>;
  planName: string;
  workspaceId: string;
  /** Null when the person may not read payments, or the plan is not Polar's. */
  invoice: FreshInvoice | null;
}) {
  const t = useT();
  const { formatDate } = useLocale();
  const opening = useOrderInvoice(workspaceId);
  if (phase === "waiting")
    return <Banner title={t("billing.checkout.waitingTitle")}>{t("billing.checkout.waitingBody")}</Banner>;
  if (phase === "done")
    return (
      <Banner tone="success" title={t("billing.checkout.doneTitle", { name: plan })}>
        <div className="flex flex-col gap-4">
          <p>{t("billing.checkout.doneBody")}</p>
          {invoice === null ? null : invoice.kind === "ready" ? (
            <div className="flex flex-wrap items-center gap-4">
              <p className="font-medium text-primary">{t("billing.invoiceReady.title")}</p>
              <Button
                size="compact"
                variant="secondary"
                icon={<Download />}
                disabled={opening.isPending}
                aria-label={t("billing.payments.downloadFor", {
                  date: formatDate(invoice.order.createdAt, { dateStyle: "medium" }),
                })}
                onClick={() => opening.mutate(invoice.order.id)}
              >
                {opening.isPending ? t("billing.opening") : t("billing.payments.download")}
              </Button>
              {opening.isError ? <ProblemBanner error={opening.error} /> : null}
            </div>
          ) : (
            <p>{t("billing.invoiceReady.soon")}</p>
          )}
        </div>
      </Banner>
    );
  if (phase === "late")
    return (
      <Banner tone="warning" title={t("billing.checkout.lateTitle")}>
        {t("billing.checkout.lateBody", { email: BRAND.contactEmail })}
      </Banner>
    );
  return null;
}

function CurrentPlan({
  workspaceId,
  subscription,
  name,
  demo,
  canManage,
  canChoose,
  portalBusy,
  onManage,
}: {
  workspaceId: string;
  subscription: Subscription | null;
  name: string;
  /** A running demo with no live paid plan; it replaces the plan shown. */
  demo: { name: string; endsAt: Date } | null;
  canManage: boolean;
  canChoose: boolean;
  portalBusy: boolean;
  onManage: () => void;
}) {
  const t = useT();
  const { formatDate } = useLocale();
  const polar = subscription?.provider === "polar";
  const now = Date.now();
  const current = subscription === null ? null : planState(subscription, now);
  const state = current === null ? null : STATE[current];
  const quota = useQuota(workspaceId);
  return (
    <SetCard
      title={t("billing.current.title")}
      icon={<CreditCard />}
      actions={
        polar && canManage ? (
          <Button variant="primary" disabled={portalBusy} onClick={onManage}>
            {portalBusy ? t("billing.opening") : t("billing.manage")}
          </Button>
        ) : null
      }
      foot={
        quota.data === undefined ? null : (
          <div className="wk-usage">
            <UsageRows workspaceId={workspaceId} />
          </div>
        )
      }
    >
      {demo !== null ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <p dir="auto" className="text-heading text-primary">
              {demo.name}
            </p>
            <Badge>{t("billing.status.demo")}</Badge>
          </div>
          <p className="text-body text-secondary">
            <span className="tabular-nums">
              {t("billing.demo.ends", { date: formatDate(demo.endsAt, { dateStyle: "long", timeStyle: "short" }) })}
            </span>
            {" · "}
            <span className="tabular-nums">{demoLeftText(demoLeft(demo.endsAt, now), t)}</span>
          </p>
          {canManage && !canChoose ? null : (
            <p className="text-small text-tertiary">
              {t(canManage ? "billing.demo.detail" : "billing.demo.detailReadOnly")}
            </p>
          )}
        </div>
      ) : subscription === null ? (
        <div className="flex flex-col gap-2">
          <p className="text-content font-medium text-primary">{t("billing.current.none")}</p>
          <p className="text-body text-secondary">
            {t(canManage && canChoose ? "billing.current.noneDetail" : "billing.current.noneDetailReadOnly")}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <p dir="auto" className="text-heading text-primary">
              {name}
            </p>
            {state === null ? null : (
              <Badge {...(state.tone === undefined ? {} : { tone: state.tone })}>
                {t(state.label, { date: formatDate(subscription.currentPeriodEnd, { dateStyle: "medium" }) })}
              </Badge>
            )}
          </div>
          <p className="text-body text-secondary">
            {t(subscription.interval === "monthly" ? "billing.interval.monthly" : "billing.interval.annual")}
            {" · "}
            <span className="tabular-nums">
              {t(PERIOD[periodLine(subscription, now)], {
                date: formatDate(subscription.currentPeriodEnd, { dateStyle: "long" }),
              })}
            </span>
          </p>
          <p className="text-small text-tertiary">
            {polar
              ? // An ended plan has nothing left to cancel or change: the portal stays for its history.
                canManage && current !== "ended"
                ? `${t("billing.source.polar")} ${t("billing.manageHelp")}`
                : t("billing.source.polar")
              : t(canManage ? "billing.source.manual" : "billing.source.manualReadOnly")}
          </p>
        </div>
      )}
    </SetCard>
  );
}

function demoLeftText(left: DemoLeft, t: ReturnType<typeof useT>): string {
  if (left.unit === "soon") return t("billing.demo.leftSoon");
  return t(left.unit === "days" ? "billing.demo.leftDays" : "billing.demo.leftHours", { count: left.count });
}

function Plans({
  workspaceId,
  billing,
  plans,
  canManage,
  locked,
  busyKey,
  failed,
  onChoose,
}: {
  workspaceId: string;
  billing: WorkspaceBilling;
  plans: ReturnType<typeof usePublicPlans>;
  canManage: boolean;
  locked: boolean;
  busyKey: string | null;
  /** The plan whose checkout failed, and how. */
  failed: { planKey: string; error: unknown } | null;
  onChoose: (planKey: string, interval: PlanInterval) => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const current = billing.subscription;
  const [chosen, setChosen] = useState<PlanInterval>(current?.interval ?? "monthly");
  const members = useMembers(workspaceId);
  const owners = useMemo(() => {
    const names = (members.data ?? []).filter((m) => m.role === "owner").map((m) => m.name || m.email);
    return names.length === 0 ? null : new Intl.ListFormat(locale, { type: "disjunction" }).format(names);
  }, [members.data, locale]);
  const enabled = billing.configured && canManage && !locked && busyKey === null;

  return (
    <section className="flex flex-col gap-6" aria-labelledby="billing-plans">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="billing-plans" className="text-title text-primary">
          {t("billing.plans.title")}
        </h2>
        {(plans.data?.length ?? 0) === 0 ? null : (
          <fieldset className="wk-segments m-0" aria-label={t("billing.period.label")}>
            {INTERVALS.map((i) => (
              <button
                key={i.id}
                type="button"
                className={SEGMENT_ITEM}
                aria-pressed={chosen === i.id}
                onClick={() => setChosen(i.id)}
              >
                {t(i.label)}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      {!billing.configured ? (
        <Banner title={t("billing.notConfigured.title")}>
          {t("billing.notConfigured.body", { email: BRAND.contactEmail })}
        </Banner>
      ) : !canManage ? (
        <Banner title={t("billing.ownerOnly.title")}>
          {owners === null ? t("billing.ownerOnly.bodyAny") : t("billing.ownerOnly.body", { names: owners })}
        </Banner>
      ) : null}
      {plans.isError ? (
        <ProblemBanner error={plans.error} />
      ) : plans.isPending ? (
        <PlanSkeletons />
      ) : plans.data.length === 0 ? (
        <EmptyCard title={t("billing.empty.title")} detail={t("billing.empty.detail", { email: BRAND.contactEmail })} />
      ) : (
        <ul className="wk-plans">
          {plans.data.map((plan) => (
            <li
              key={plan.key}
              className="flex"
              data-current={(current?.planKey === plan.key && current.interval === chosen) || undefined}
            >
              <PlanCard
                plan={plan}
                interval={chosen}
                current={current?.planKey === plan.key && current.interval === chosen}
                enabled={enabled}
                busy={busyKey === plan.key}
                error={failed?.planKey === plan.key ? failed.error : null}
                onChoose={() => onChoose(plan.key, chosen)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanCard({
  plan,
  interval,
  current,
  enabled,
  busy,
  error,
  onChoose,
}: {
  plan: PublicPlan;
  interval: PlanInterval;
  current: boolean;
  enabled: boolean;
  busy: boolean;
  error: unknown;
  onChoose: () => void;
}) {
  const t = useT();
  const { locale } = useLocale();
  const arabic = locale === "ar";
  const name = arabic && plan.nameAr ? plan.nameAr : plan.name;
  const description = arabic && plan.descriptionAr ? plan.descriptionAr : plan.description;
  const price = priceView(plan.prices, interval);
  const Glyph = TIER_ICON[plan.capabilities.modelTier];
  const limits = [
    plan.limits.agents === null
      ? t("agentsHome.plan.unlimitedAgents")
      : t("agentsHome.plan.agents", { count: plan.limits.agents }),
    t("agentsHome.plan.turns", { count: plan.limits.turnsPerMonth }),
    t("billing.plan.members", { count: plan.limits.members }),
    t(TIER[plan.capabilities.modelTier]),
  ];

  return (
    <Card className="w-full" label={name}>
      <div className="flex flex-1 flex-col gap-6">
        <div className="flex items-center justify-between gap-4">
          <div className="wk-plans__name wk-draws">
            <Glyph aria-hidden="true" />
            <h3 dir="auto" className="truncate text-title text-primary">
              {name}
            </h3>
          </div>
          {current ? <Badge>{t("billing.plan.current")}</Badge> : null}
        </div>
        <div className="flex flex-col gap-2">
          {price.kind === "price" ? (
            <>
              <p className="flex items-baseline gap-3">
                {/* Prices are in US dollars in every language, so the figure keeps its own order. */}
                <span dir="ltr" className="text-stat text-primary tabular-nums">
                  {formatMoney(price.amountCents, plan.prices.currency)}
                </span>
                <span className="whitespace-nowrap text-body text-secondary">
                  {t(price.per === "month" ? "billing.price.perMonth" : "billing.price.perYear")}
                </span>
              </p>
              {price.perMonthCents === null ? null : (
                <p className="text-small text-secondary">
                  {t("billing.price.yearDetail", {
                    amount: `\u2066${formatMoney(price.perMonthCents, plan.prices.currency)}\u2069`,
                  })}
                  {price.savingPercent === null
                    ? null
                    : ` · ${t("billing.price.saving", { percent: price.savingPercent })}`}
                </p>
              )}
            </>
          ) : (
            <>
              <p className="text-heading text-primary">
                {t(price.kind === "contact" ? "billing.price.custom" : "billing.price.monthlyOnly")}
              </p>
              <p className="text-small text-secondary">
                {t(price.kind === "contact" ? "billing.price.customDetail" : "billing.price.monthlyOnlyDetail")}
              </p>
            </>
          )}
        </div>
        {description ? (
          <p dir="auto" className="text-body text-secondary">
            {description}
          </p>
        ) : null}
        <ul className="wk-plans__facts flex flex-1 flex-col gap-3">
          {limits.map((line) => (
            <li key={line} className="flex items-center gap-3 text-body text-secondary">
              <Check className="size-icon-sm shrink-0 text-primary" strokeWidth={2} aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        {/* A failed checkout is said where it was asked for, next to the button pressed. */}
        {error ? <ProblemBanner error={error} /> : null}
        {price.kind === "contact" ? (
          <a className={`${buttonClasses("secondary")} w-full`} href={`mailto:${BRAND.contactEmail}`}>
            {t("billing.contact")}
          </a>
        ) : (
          <Button className="w-full" disabled={!enabled || price.kind !== "price"} onClick={onChoose}>
            {busy ? t("billing.opening") : t("billing.choose", { name })}
          </Button>
        )}
      </div>
    </Card>
  );
}

/**
 * Payments (ADR-106): each Polar order with its amount, its state and its invoice. Owners and admins
 * only (`workspace.update`, which the api checks too). Changing the card or cancelling stays in
 * Polar's portal, behind "Manage billing" above.
 */
function Payments({ workspaceId }: { workspaceId: string }) {
  const t = useT();
  const orders = useBillingOrders(workspaceId, true);
  const invoice = useOrderInvoice(workspaceId);
  const failedId = invoice.isError ? (invoice.variables ?? null) : null;
  const busyId = invoice.isPending ? (invoice.variables ?? null) : null;

  // A table runs to the card's edges; a message keeps the card's padding.
  const table = !orders.isError && (orders.isPending || orders.data.length > 0);
  return (
    <SetCard title={t("billing.payments.title")} icon={<Receipt />} flush={table} busy={orders.isPending}>
      {orders.isError ? (
        <ProblemBanner error={orders.error} />
      ) : orders.isPending ? (
        <PaymentsSkeleton />
      ) : orders.data.length === 0 ? (
        <EmptyState title={t("billing.payments.empty.title")} detail={t("billing.payments.empty.detail")} />
      ) : (
        <Table label={t("billing.payments.title")}>
          <PaymentsHead />
          <tbody>
            {orders.data.map((order) => (
              <OrderRow
                key={order.id}
                order={order}
                busy={busyId === order.id}
                // One Polar invoice opens at a time, so a second click cannot race the first.
                disabled={busyId !== null}
                error={failedId === order.id ? invoice.error : null}
                onInvoice={() => invoice.mutate(order.id)}
              />
            ))}
          </tbody>
        </Table>
      )}
    </SetCard>
  );
}

function PaymentsHead() {
  const t = useT();
  return (
    <THead>
      <tr>
        <Th>{t("billing.payments.date")}</Th>
        <Th className="w-full">{t("billing.payments.description")}</Th>
        <Th>{t("billing.payments.amount")}</Th>
        <Th>{t("billing.payments.status")}</Th>
        <Th>
          <span className="sr-only">{t("billing.payments.invoiceColumn")}</span>
        </Th>
      </tr>
    </THead>
  );
}

/**
 * One payment, with its invoice. The invoice is Polar's own: Polar is the merchant of record and its
 * terms (§10.1) bar Wakeelk from issuing an invoice for a sale made through it (ADR-106 amendment 11).
 */
function OrderRow({
  order,
  busy,
  disabled,
  error,
  onInvoice,
}: {
  order: BillingOrder;
  busy: boolean;
  disabled: boolean;
  error: unknown;
  onInvoice: () => void;
}) {
  const t = useT();
  const { formatDate } = useLocale();
  const status = orderStatus(order);
  const currency = order.currency.toUpperCase();
  const date = formatDate(order.createdAt, { dateStyle: "medium" });
  return (
    <>
      <Tr>
        <Td className="text-secondary">{date}</Td>
        <Td className="max-w-0 truncate text-primary">
          <span dir="auto">{order.description}</span>
        </Td>
        <Td>
          <span className="flex flex-col">
            {/* US dollars in every language, written as Polar's receipt writes them. */}
            <span dir="ltr" className="text-primary">
              {formatMoney(order.totalAmount, currency)}
            </span>
            {status === "partiallyRefunded" ? (
              <span className="text-small text-secondary">
                {t("billing.payments.refunded", {
                  amount: `\u2066${formatMoney(order.refundedAmount, currency)}\u2069`,
                })}
              </span>
            ) : null}
          </span>
        </Td>
        <Td>
          <Badge {...(ORDER_STATUS[status].tone === undefined ? {} : { tone: ORDER_STATUS[status].tone })}>
            {t(ORDER_STATUS[status].label)}
          </Badge>
        </Td>
        <Td className="text-end">
          {order.paid ? (
            <Button
              size="compact"
              variant="secondary"
              icon={<Download />}
              disabled={disabled}
              aria-label={t("billing.payments.downloadFor", { date })}
              onClick={onInvoice}
            >
              {busy ? t("billing.opening") : t("billing.payments.download")}
            </Button>
          ) : null}
        </Td>
      </Tr>
      {/* A failed invoice is said on its own row, under the button that was pressed. */}
      {error ? (
        <tr className="border-b border-hairline last:border-b-0">
          <td colSpan={5} className="px-7 pb-5">
            <ProblemBanner error={error} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

/** The table's shape while the api answers: a header and three rows. */
function PaymentsSkeleton() {
  const t = useT();
  return (
    // The card says it is busy; the table stays a direct child so the card's flush edges apply.
    <>
      <span role="status" className="sr-only">
        {t("billing.payments.loading")}
      </span>
      <Table label={t("billing.payments.title")}>
        <PaymentsHead />
        <tbody aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <Tr key={i}>
              <Td>
                <Skeleton className="h-4 w-11" />
              </Td>
              <Td>
                <Skeleton className="h-4 w-widget-min" />
              </Td>
              <Td>
                <Skeleton className="h-4 w-10" />
              </Td>
              <Td>
                <Skeleton className="h-4 w-10" />
              </Td>
              <Td>
                <Skeleton className="h-4 w-11" />
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </>
  );
}
