/**
 * Where a subscription stands right now (ADR-098 §4), as a list with no imports so both the quota
 * contract and the subscription rules can use it without importing each other. `subscriptionPhase`
 * in `subscriptions.ts` decides which applies.
 */
export const SUBSCRIPTION_PHASES = ["active", "expiring", "grace", "lapsed", "suspended", "cancelled"] as const;
export type SubscriptionPhase = (typeof SUBSCRIPTION_PHASES)[number];
