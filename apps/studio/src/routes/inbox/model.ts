import type { ChannelKind, DeliveryState, Handler, InboxView, ThreadSummary } from "@wakeel/contracts/browser";
import type { MessageKey } from "../../i18n";

/** Pure helpers for the inbox screens: what a row or a state is called, kept apart so they are testable. */

export const VIEWS: {
  id: InboxView;
  key: MessageKey;
  count?: keyof import("@wakeel/contracts/browser").InboxCounts;
}[] = [
  { id: "mine", key: "inbox.view.mine", count: "mine" },
  { id: "unassigned", key: "inbox.view.unassigned", count: "unassigned" },
  { id: "ai", key: "inbox.view.ai", count: "ai" },
  { id: "all", key: "inbox.view.all", count: "all" },
  { id: "pending", key: "inbox.view.pending", count: "pending" },
  { id: "snoozed", key: "inbox.view.snoozed", count: "snoozed" },
  { id: "failed_sends", key: "inbox.view.failed", count: "failedSends" },
  { id: "resolved", key: "inbox.view.resolved" },
];

export const KIND_LABEL: Record<ChannelKind, MessageKey> = {
  whatsapp: "inbox.kind.whatsapp",
  messenger: "inbox.kind.messenger",
  instagram: "inbox.kind.instagram",
  web_chat: "inbox.kind.webChat",
  simulator: "inbox.kind.simulator",
  telegram: "inbox.kind.telegram",
  email: "inbox.kind.email",
  custom: "inbox.kind.custom",
};

/** Kinds a workspace can connect today (those with a driver); the others are not offered. */
export const CONNECTABLE_KINDS: ChannelKind[] = [
  "whatsapp",
  "messenger",
  "instagram",
  "web_chat",
  "custom",
  "simulator",
];

export const HANDLER_LABEL: Record<Handler, MessageKey> = {
  unassigned: "inbox.handler.unassigned",
  member: "inbox.handler.member",
  ai: "inbox.handler.ai",
};

export const DELIVERY_LABEL: Record<DeliveryState, MessageKey> = {
  queued: "inbox.delivery.queued",
  sending: "inbox.delivery.sending",
  sent: "inbox.delivery.sent",
  delivered: "inbox.delivery.delivered",
  read: "inbox.delivery.read",
  failed: "inbox.delivery.failed",
  unknown: "inbox.delivery.unknown",
  cancelled: "inbox.delivery.cancelled",
};

/** Whether the member can type a free reply now; `tag` is Messenger's and Instagram's longer window. */
export function canReply(thread: Pick<ThreadSummary, "windowState" | "status">): "yes" | "template_only" {
  return thread.windowState === "closed" ? "template_only" : "yes";
}

/** The retry a person may press for a message, if any: failed ones, and ones that may have been delivered. */
export function retryKind(state: DeliveryState | undefined): "retry" | "confirm" | null {
  if (state === "failed") return "retry";
  if (state === "unknown") return "confirm";
  return null;
}

/** "3 h 12 m" until `closesAt`, or null when it is not an open window. */
export function windowRemaining(closesAt: string | null, now: Date): { hours: number; minutes: number } | null {
  if (!closesAt) return null;
  const ms = new Date(closesAt).getTime() - now.getTime();
  if (ms <= 0) return null;
  return { hours: Math.floor(ms / 3_600_000), minutes: Math.floor((ms % 3_600_000) / 60_000) };
}

/** A draft kept per thread, so switching threads can never send one customer's draft to another. */
export class Drafts {
  readonly #byThread = new Map<string, string>();
  get(threadId: string): string {
    return this.#byThread.get(threadId) ?? "";
  }
  set(threadId: string, text: string): void {
    if (text === "") this.#byThread.delete(threadId);
    else this.#byThread.set(threadId, text);
  }
}

/** A new idempotency key per attempt of typing: reused only for an immediate retry of the same text. */
export function clientKey(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `ck_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}
