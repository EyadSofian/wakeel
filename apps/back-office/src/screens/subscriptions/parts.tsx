import { SubscriptionState as States, type SubscriptionState } from "@wakeel/contracts/browser";
import { Badge, type Tone } from "@wakeel/ui";
import { useMe, usePlans } from "../../api/queries";
import { type MessageKey, useT } from "../../i18n";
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
  return <Badge tone={STATE[state].tone}>{t(STATE[state].key)}</Badge>;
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
