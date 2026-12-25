import type { Channel, ChannelKind, IntegrationConnection, IntegrationProvider } from "@wakeel/contracts/browser";
import type { MessageKey } from "../../i18n";
import type { COMING } from "./coming";

/** Pure helpers for the Integrations page (ADR-140), kept apart so they are testable. */

export type Tone = "success" | "warning" | "error" | "neutral";

export const CHANNEL_ABOUT: Record<ChannelKind, MessageKey> = {
  whatsapp: "inbox.channels.about.whatsapp",
  messenger: "inbox.channels.about.messenger",
  instagram: "inbox.channels.about.instagram",
  web_chat: "inbox.channels.about.webChat",
  custom: "inbox.channels.about.custom",
  simulator: "inbox.channels.about.simulator",
  telegram: "inbox.channels.about.telegram",
  email: "inbox.channels.about.custom",
};

export type CatalogEntry =
  | { type: "channel"; id: ChannelKind; soon?: boolean }
  | { type: "app"; id: IntegrationProvider };

/**
 * Everything the page lists, by what it is for, in the order a customer usually wants it: what can be
 * connected today, then (from `coming.ts`) what cannot be yet.
 */
export const CATALOG = [
  {
    id: "channels",
    entries: [
      { type: "channel", id: "whatsapp" },
      { type: "channel", id: "messenger" },
      { type: "channel", id: "instagram" },
      { type: "channel", id: "web_chat" },
      { type: "channel", id: "telegram", soon: true },
    ],
  },
  { id: "crm", entries: [{ type: "app", id: "zoho_crm" }] },
  { id: "erp", entries: [{ type: "app", id: "odoo" }] },
  { id: "store", entries: [] },
  { id: "payments", entries: [] },
  { id: "shipping", entries: [] },
  { id: "support", entries: [] },
  { id: "calendar", entries: [] },
  { id: "files", entries: [{ type: "app", id: "google_sheets" }] },
  { id: "team", entries: [{ type: "app", id: "email" }] },
  { id: "marketing", entries: [] },
  {
    id: "automation",
    entries: [
      { type: "app", id: "database" },
      { type: "channel", id: "custom" },
      { type: "channel", id: "simulator" },
    ],
  },
] as const satisfies readonly { id: keyof typeof COMING; entries: readonly CatalogEntry[] }[];

export type GroupId = (typeof CATALOG)[number]["id"];

export type Connected = { type: "channel"; item: Channel } | { type: "app"; item: IntegrationConnection };

export function channelState(c: Channel): { tone: Tone; label: MessageKey } {
  if (c.status !== "active") {
    // Paused on purpose is quiet; paused with something to fix is not.
    const quiet = c.status === "paused" && (c.health === "healthy" || c.health === "unknown");
    return { tone: quiet ? "neutral" : "warning", label: `inbox.channelStatus.${c.status}` };
  }
  const tone = { healthy: "success", warning: "warning", error: "error", unknown: "neutral" } as const;
  return { tone: tone[c.health], label: `inbox.health.${c.health}` };
}

export const APP_TONE = { connected: "success", error: "warning", expired: "error" } as const satisfies Record<
  IntegrationConnection["status"],
  Tone
>;

const URGENCY: Record<Tone, number> = { error: 0, warning: 1, neutral: 2, success: 2 };
const toneOf = (c: Connected): Tone => (c.type === "channel" ? channelState(c.item).tone : APP_TONE[c.item.status]);

/** What needs a person first, then the order they were connected in. */
export function byUrgency(rows: readonly Connected[]): Connected[] {
  return [...rows].sort(
    (a, b) => URGENCY[toneOf(a)] - URGENCY[toneOf(b)] || a.item.createdAt.localeCompare(b.item.createdAt),
  );
}

/** The one public fact that tells two connections to the same app apart. */
export function appAddress(c: IntegrationConnection): string | undefined {
  const s = c.settings;
  if (c.provider === "database") return [s.host, s.database].filter(Boolean).join(" / ") || undefined;
  return s.url?.replace(/^https?:\/\//, "") ?? s.accountEmail ?? s.fromEmail ?? s.host ?? s.dataCentre;
}

/**
 * Whether every word typed begins a word of the texts, whatever its case, so "sap" does not find
 * WhatsApp. An Arabic word may also be found inside another, where an article or a preposition is
 * written joined to it.
 */
export function matches(query: string, ...texts: (string | undefined)[]): boolean {
  const words = (s: string) => s.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u);
  const text = ` ${words(texts.join(" ")).join(" ")}`;
  return words(query).every((word) => text.includes(/\p{Script=Arabic}/u.test(word) ? word : ` ${word}`));
}
