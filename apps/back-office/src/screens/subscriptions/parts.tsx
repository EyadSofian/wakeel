import { SubscriptionState as States, type Subscription, type SubscriptionState } from "@wakeel/contracts/browser";
import { Badge, type Tone } from "@wakeel/ui";
import { FlaskConical } from "lucide-react";
import { useMe, usePlans } from "../../api/queries";
import { type MessageKey, useLocale, useT } from "../../i18n";
import { demoLeft, formatDemoLeft } from "../../lib/demo-time";
import { usePlanName } from "../plans/parts";

/** Every state a list row or the workspace card can show, worded and toned once. */
export const STATE: Record<SubscriptionState, { key: MessageKey; tone: Tone | undefined }> = {
  active: { key: "subs.state.active", tone: "success" },
  expiring: { key: "subs.state.expiring", tone: "warning" },
  grace: { key: "subs.state.grace", tone: "warning" },
  lapsed: { key: "subs.state.lapsed", tone: "error" },
  suspended: { key: "subs.state.suspended", tone: "error" },
  cancelled: { key: "subs.state.cancelled", tone: undefined },
  trialing: { key: "subs.state.trialing", tone: "info" },
  none: { key: "subs.state.none", tone: undefined },
};

export const ALL_STATES = States.options;

export function StateBadge({ state }: { state: SubscriptionState }) {
  const t = useT();
  return (
    <Badge tone={STATE[state].tone}>
      {/* A demo shares the neutral tone with "No plan"; the flask is what sets it apart at a glance. */}
      {state === "trialing" ? <FlaskConical className="size-icon-sm" strokeWidth={1.5} aria-hidden="true" /> : null}
      {t(STATE[state].key)}
    </Badge>
  );
}

/**
 * When a demo ends, as a date and as time left: "Dec 11, 9:00 AM" over "in 23 hours", or
 * "Ended" once the clock has passed it, even before the janitor has marked it. No year: a demo runs
 * for days, and the shorter date keeps the row's actions on a 1280 screen.
 */
export function DemoEnds({ endsAt, now }: { endsAt: Date; now: Date }) {
  const t = useT();
  const { locale, formatDate } = useLocale();
  const left = demoLeft(endsAt, now);
  return (
    <span className="flex flex-col">
      <span className="tabular-nums text-primary">
        {formatDate(endsAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
      </span>
      <span className={left.ended ? "text-small text-error" : "text-small text-secondary"}>
        {left.ended ? t("demo.ended") : formatDemoLeft(left, locale)}
      </span>
    </span>
  );
}

/** What happens at the end of a subscription's period, in words: renews, cancels, ended or runs until. */
export function usePeriodLine() {
  const t = useT();
  const { formatDate } = useLocale();
  return (s: Subscription): string => {
    const end = formatDate(s.currentPeriodEnd, { dateStyle: "medium" });
    if (s.status === "cancelled") return t("subs.ended");
    if (s.provider !== "polar") return t("subs.runsUntil", { date: end });
    return s.cancelAtPeriodEnd ? t("subs.cancelsOn", { date: end }) : t("subs.renewsOn", { date: end });
  };
}

/** "Business · v2" from the catalogue, or the key as a name when the catalogue cannot be read. */
export function usePlanLabel() {
  const me = useMe();
  const plans = usePlans(me.data?.permissions.includes("plans.read") ?? false);
  const nameOf = usePlanName();
  return (key: string, version?: number) => {
    const family = plans.data?.find((f) => f.key === key);
    // Without the catalogue (a role without plans.read), the key reads as a name: "starter" → "Starter".
    const name = family ? nameOf(family.published ?? family.latest) : `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
    return version === undefined ? name : `${name} · v${version}`;
  };
}
