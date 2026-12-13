import {
  BRIDGE_EVENT_TYPES,
  type BridgeDelivery,
  ERRORS,
  type ErrorCode,
  type StudioConnection,
} from "@wakeel/contracts/browser";
import type { Tone } from "@wakeel/ui";
import type { LocaleContextValue, MessageKey } from "../../i18n";
import { errorText } from "../../i18n/problems";

/** Pure helpers for the Connections screens (task 5.5, design system §5.11). */

/** Event types in the order the API documents them, with the catalogue keys of what a builder reads. */
export const EVENT_LABELS: Record<(typeof BRIDGE_EVENT_TYPES)[number], { label: MessageKey; help: MessageKey }> = {
  "message.created": { label: "connections.event.messageCreated", help: "connections.event.messageCreated.help" },
  typing: { label: "connections.event.typing", help: "connections.event.typing.help" },
  "handoff.requested": {
    label: "connections.event.handoffRequested",
    help: "connections.event.handoffRequested.help",
  },
  "conversation.ended": {
    label: "connections.event.conversationEnded",
    help: "connections.event.conversationEnded.help",
  },
  "turn.completed": { label: "connections.event.turnCompleted", help: "connections.event.turnCompleted.help" },
  error: { label: "connections.event.error", help: "connections.event.error.help" },
};
export const EVENT_TYPES = BRIDGE_EVENT_TYPES;

/** Catalogue keys for what a connection runs. */
export const TARGET_LABELS = {
  production: "connections.target.production",
  draft: "connections.target.draft",
} as const satisfies Record<StudioConnection["target"], MessageKey>;

export function connectionStatus(c: Pick<StudioConnection, "status">): { label: MessageKey; tone: Tone | undefined } {
  switch (c.status) {
    case "active":
      return { label: "connections.status.active", tone: "success" };
    case "paused":
      return { label: "connections.status.paused", tone: undefined };
    case "disabled":
      return { label: "connections.status.disabled", tone: "error" };
  }
}

export function deliveryStatus(d: Pick<BridgeDelivery, "status">): { label: MessageKey; tone: Tone | undefined } {
  switch (d.status) {
    case "delivered":
      return { label: "connections.delivery.delivered", tone: "success" };
    case "pending":
      return { label: "connections.delivery.pending", tone: undefined };
    case "failed":
      return { label: "connections.delivery.failed", tone: "warning" };
    case "dead":
      return { label: "connections.delivery.dead", tone: "error" };
  }
}

/**
 * Every code a delivery can carry, worded in the catalogue. The webhook codes read as errors.ts
 * does; egress's codes are worded in errors.ts for bot code and take placeholders a delivery has no
 * values for, so for a webhook they read differently.
 */
const DELIVERY_WORDING: Record<string, { title: MessageKey; fix: MessageKey }> = {
  webhook_rejected: {
    title: "connections.error.webhookRejected.title",
    fix: "connections.error.webhookRejected.fix",
  },
  webhook_redirected: {
    title: "connections.error.webhookRedirected.title",
    fix: "connections.error.webhookRedirected.fix",
  },
  webhook_secret_missing: {
    title: "connections.error.webhookSecretMissing.title",
    fix: "connections.error.webhookSecretMissing.fix",
  },
  webhook_stale: { title: "connections.error.webhookStale.title", fix: "connections.error.webhookStale.fix" },
  fetch_blocked: { title: "connections.error.fetchBlocked.title", fix: "connections.error.fetchBlocked.fix" },
  fetch_failed: { title: "connections.error.fetchFailed.title", fix: "connections.error.fetchFailed.fix" },
  rate_limited: { title: "connections.error.rateLimited.title", fix: "connections.error.rateLimited.fix" },
  connection_disabled: {
    title: "connections.error.connectionDisabled.title",
    fix: "connections.error.connectionDisabled.fix",
  },
};

/**
 * A delivery error code as a sentence and its fix in the active locale. A code outside the
 * delivery set falls back to errors.ts; an unknown code shows as it is.
 */
export function describeError(
  code: string | null | undefined,
  t: LocaleContextValue["t"],
  locale = "en",
): { title: string; fix: string } | undefined {
  if (!code) return undefined;
  const wording = DELIVERY_WORDING[code];
  if (wording) return { title: t(wording.title), fix: t(wording.fix) };
  if (!(code in ERRORS)) return { title: code, fix: "" };
  return errorText(code as ErrorCode, locale);
}

/** Every code a delivery or a test event can carry (ADR-028 §10). */
export const DELIVERY_ERROR_CODES = [
  "webhook_rejected",
  "webhook_redirected",
  "webhook_secret_missing",
  "webhook_stale",
  "fetch_blocked",
  "fetch_failed",
  "rate_limited",
  "connection_disabled",
] as const;

/** The host of a webhook URL for the list, or the URL itself if it does not parse. */
export function webhookHost(url: string | null): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** A delivery can be sent again when its latest attempt failed and nothing is pending (ADR-029 §3). */
export const canReplay = (d: Pick<BridgeDelivery, "status">) => d.status === "dead" || d.status === "failed";
