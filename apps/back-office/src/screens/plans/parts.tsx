import type { AdminPlan, PlanPrices } from "@wakeel/contracts/browser";
import { Badge, Card } from "@wakeel/ui";
import { Eye } from "lucide-react";
import type { ReactNode } from "react";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { annualSaving, CAPABILITY_FLAGS, OPTIONAL_LIMITS, REQUIRED_LIMITS } from "./model";

/**
 * Small pieces the plan screens share: how a status, a price, a limit and a plan's name read, and
 * the pricing-card preview. Each is used on more than one screen, so each is spelled once.
 */

const STATUS: Record<AdminPlan["status"], { key: MessageKey; tone: "success" | "warning" | undefined }> = {
  published: { key: "plans.statusPublished", tone: "success" },
  draft: { key: "plans.statusDraft", tone: "warning" },
  retired: { key: "plans.statusRetired", tone: undefined },
};

export function StatusBadge({ plan }: { plan: Pick<AdminPlan, "status" | "version"> }) {
  const t = useT();
  const s = STATUS[plan.status];
  return <Badge tone={s.tone}>{t(s.key, { version: plan.version })}</Badge>;
}

/** The plan's name in the interface language, falling back to English where no Arabic was written. */
export function usePlanName() {
  const { locale } = useLocale();
  return (plan: Pick<AdminPlan, "name" | "nameAr">) => (locale === "ar" && plan.nameAr ? plan.nameAr : plan.name);
}

/**
 * An amount in the plan's currency. Wrapped in a left-to-right isolate (U+2066 … U+2069), so the
 * figure and its currency sign keep their order inside an Arabic sentence.
 */
export function useMoney() {
  const { formatNumber } = useLocale();
  return (cents: number, currency: string) =>
    `\u2066${formatNumber(cents / 100, { style: "currency", currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 })}\u2069`;
}

/** One interval's price as a short phrase: an amount, "Contact sales", or "Not offered". */
export function PriceText({ prices, interval }: { prices: PlanPrices | null; interval: "monthly" | "annual" }) {
  const t = useT();
  const money = useMoney();
  const price = prices?.[interval] ?? null;
  if (prices === null || price === null) return <span className="text-tertiary">{t("plans.notOffered")}</span>;
  if (price.contactSales || price.amountCents === null) return <span>{t("plans.contactSales")}</span>;
  return <span dir="ltr">{money(price.amountCents, prices.currency)}</span>;
}

export const LIMIT_LABEL: Record<(typeof REQUIRED_LIMITS)[number] | (typeof OPTIONAL_LIMITS)[number], MessageKey> = {
  agents: "plans.limit.agents",
  workspaces: "plans.limit.workspaces",
  members: "plans.limit.members",
  turnsPerMonth: "plans.limit.turnsPerMonth",
  storageBytes: "plans.limit.storageGb",
  clientWorkspaces: "plans.limit.clientWorkspaces",
  membersPerClientWorkspace: "plans.limit.membersPerClientWorkspace",
  customDomains: "plans.limit.customDomains",
  concurrentRuns: "plans.limit.concurrentRuns",
};

export const CAPABILITY_LABEL: Record<(typeof CAPABILITY_FLAGS)[number], MessageKey> = {
  agency: "plans.cap.agency",
  templates: "plans.cap.templates",
  evaluations: "plans.cap.evaluations",
  whiteLabel: "plans.cap.whiteLabel",
};

export const TIER_LABEL: Record<AdminPlan["capabilities"]["modelTier"], MessageKey> = {
  standard: "plans.tier.standard",
  advanced: "plans.tier.advanced",
  premium: "plans.tier.premium",
};

/** A limit's value as read on a card: storage in GB, "No cap" for uncapped agents. */
export function useLimitText() {
  const t = useT();
  const { formatNumber } = useLocale();
  return (key: keyof AdminPlan["limits"], value: number | null | undefined): string => {
    if (value === undefined) return "";
    if (value === null) return t("plans.noCap");
    // Isolated left to right, like money, so "10 GB" does not read "GB 10" in Arabic.
    if (key === "storageBytes") return `\u2066${formatNumber(Number((value / 1024 ** 3).toFixed(2)))} GB\u2069`;
    return formatNumber(value);
  };
}

/**
 * What a visitor will see on the pricing page, drawn from the stored plan: the name, the price, the
 * annual saving, and every allowance. Not the site's own card — that lives in another app — but the
 * same facts in the same order, so an administrator reads what they are about to publish.
 */
export function PlanPreview({ plan, title }: { plan: AdminPlan; title?: ReactNode }) {
  const t = useT();
  const nameOf = usePlanName();
  const { locale } = useLocale();
  const money = useMoney();
  const limitText = useLimitText();
  const description = locale === "ar" && plan.descriptionAr ? plan.descriptionAr : plan.description;
  const saving = plan.prices ? annualSaving(plan.prices.monthly, plan.prices.annual) : null;
  const monthly = plan.prices?.monthly;

  return (
    <Card title={title ?? t("plans.preview")} icon={<Eye />}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="text-heading font-semibold text-primary" dir="auto">
            {nameOf(plan)}
          </p>
          {description === "" ? null : (
            <p className="text-body text-secondary" dir="auto">
              {description}
            </p>
          )}
        </div>
        <p className="flex items-baseline gap-2">
          {monthly === undefined ? (
            <span className="text-body text-tertiary">{t("plans.notOffered")}</span>
          ) : monthly.contactSales || monthly.amountCents === null ? (
            <span className="text-heading font-semibold">{t("plans.contactSales")}</span>
          ) : (
            <>
              <span className="text-stat font-semibold tabular-nums" dir="ltr">
                {money(monthly.amountCents, plan.prices?.currency ?? "USD")}
              </span>
              <span className="text-small text-secondary">{t("plans.perMonth")}</span>
            </>
          )}
        </p>
        {plan.prices?.annual ? (
          <p className="text-small text-secondary">
            {t("plans.annualLine", {
              price:
                plan.prices.annual.amountCents === null
                  ? t("plans.contactSales")
                  : money(plan.prices.annual.amountCents, plan.prices.currency),
            })}
            {saving === null || saving <= 0 ? "" : ` · ${t("plans.annualSaving", { percent: saving })}`}
          </p>
        ) : null}
        <ul className="flex flex-col gap-3 border-t border-hairline pt-5">
          {[...REQUIRED_LIMITS, ...OPTIONAL_LIMITS]
            .filter((key) => plan.limits[key] !== undefined)
            .map((key) => (
              <li key={key} className="flex items-baseline justify-between gap-4 text-body">
                <span className="text-secondary">
                  {t(key === "storageBytes" ? "plans.limit.storage" : LIMIT_LABEL[key])}
                </span>
                <span className="font-medium tabular-nums">{limitText(key, plan.limits[key])}</span>
              </li>
            ))}
          <li className="flex items-baseline justify-between gap-4 text-body">
            <span className="text-secondary">{t("plans.modelTier")}</span>
            <span className="font-medium">{t(TIER_LABEL[plan.capabilities.modelTier])}</span>
          </li>
        </ul>
        <div className="flex flex-wrap gap-2">
          {CAPABILITY_FLAGS.filter((f) => plan.capabilities[f]).map((f) => (
            <Badge key={f}>{t(CAPABILITY_LABEL[f])}</Badge>
          ))}
          {plan.isPublic ? null : <Badge tone="warning">{t("plans.hiddenFromSite")}</Badge>}
        </div>
      </div>
    </Card>
  );
}
