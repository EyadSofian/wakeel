import type { ConsentState, DeliveryState, WindowState } from "@wakeel/contracts";

/**
 * Delivery states only move forward (ADR-114 §4): an out-of-order provider status never moves a
 * message backwards. `unknown` (the provider may have delivered it) is resolved by a later receipt;
 * `failed` after `delivered` is ignored; `cancelled` only applies to something not yet sent.
 */
const RANK: Partial<Record<DeliveryState, number>> = { queued: 0, sending: 1, sent: 2, delivered: 3, read: 4 };

export function advanceDelivery(current: DeliveryState, next: DeliveryState): DeliveryState {
  if (current === next) return current;
  const c = RANK[current];
  const n = RANK[next];
  if (c !== undefined && n !== undefined) return n > c ? next : current;
  if (next === "cancelled") return current === "queued" ? "cancelled" : current;
  if (next === "unknown") return current === "sending" ? "unknown" : current;
  if (next === "failed")
    return current === "queued" || current === "sending" || current === "sent" || current === "unknown"
      ? "failed"
      : current;
  // `next` is positive and `current` is failed, unknown or cancelled.
  if (current === "unknown") return next;
  return current;
}

/** Retry delays for a send the provider asked us to repeat: 5 s, 30 s, 2 min, then give up. */
const BACKOFF_SECONDS = [5, 30, 120];

export function retryDelaySeconds(attempt: number): number | null {
  return BACKOFF_SECONDS[attempt - 1] ?? null;
}

export type CancelCode =
  | "channel_not_active"
  | "taken_over"
  | "handler_changed"
  | "stale_reply"
  | "opted_out"
  | "window_closed";

export interface SendContext {
  source: "member" | "agent" | "automation";
  channelActive: boolean;
  handler: "unassigned" | "member" | "ai";
  aiPaused: boolean;
  /** A customer message arrived after the one this send answers. */
  newerInbound: boolean;
  consent: ConsentState;
  window: WindowState;
  /** The send is an approved template, which may go through a closed window. */
  isTemplate: boolean;
  /** The channel's human-agent tag window applies and the member chose to use it. */
  usesAgentTag: boolean;
}

/**
 * The dispatcher's last check before anything leaves (ADR-113 §4). A member's explicit reply is
 * only stopped by an inactive channel or a closed window; what automation queued is also dropped
 * when a person took over, the agent was paused, a newer customer message made it stale, or the
 * customer opted out. Returns `null` when it may go.
 */
export function revalidateSend(ctx: SendContext): CancelCode | null {
  if (!ctx.channelActive) return "channel_not_active";
  if (ctx.window === "closed" && !ctx.isTemplate) return "window_closed";
  if (ctx.window === "tag" && !ctx.usesAgentTag && !ctx.isTemplate) return "window_closed";
  if (ctx.source === "member") return null;
  if (ctx.aiPaused || ctx.handler === "member") return "taken_over";
  if (ctx.source === "agent" && ctx.handler !== "ai") return "handler_changed";
  if (ctx.newerInbound) return "stale_reply";
  if (ctx.source === "automation" && ctx.consent === "opted_out") return "opted_out";
  return null;
}
