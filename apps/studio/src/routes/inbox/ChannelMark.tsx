import type { ChannelKind } from "@wakeel/contracts/browser";
import { FlaskConical, Globe, type LucideIcon, MessageSquare, Webhook } from "lucide-react";
import { CHANNEL_MARKS } from "../auth/channel-marks";

/**
 * A channel's mark in its own colour on a soft tile (ADR-112). WhatsApp, Messenger, Instagram,
 * Telegram and Chatwoot use their brand marks (simple-icons, CC0, recorded in THIRD_PARTY_NOTICES.md);
 * the channels with no brand (website chat, a custom integration, the simulator) use plain icons.
 * Decorative: the name is always written next to it.
 */
const BRAND: Partial<Record<string, keyof typeof CHANNEL_MARKS>> = {
  whatsapp: "whatsapp",
  messenger: "messenger",
  instagram: "instagram",
  telegram: "telegram",
  chatwoot: "chatwoot",
};
const PLAIN: Record<string, LucideIcon> = {
  web_chat: Globe,
  custom: Webhook,
  simulator: FlaskConical,
  email: MessageSquare,
};

export function ChannelMark({ kind, size = "md" }: { kind: ChannelKind | "chatwoot"; size?: "sm" | "md" | "lg" }) {
  const brand = BRAND[kind];
  const Plain = PLAIN[kind] ?? MessageSquare;
  return (
    <span className={`wk-mark wk-mark--${size}`} data-channel={kind} aria-hidden="true">
      {brand ? (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false" aria-hidden="true">
          <path d={CHANNEL_MARKS[brand].path} />
        </svg>
      ) : (
        <Plain strokeWidth={1.75} />
      )}
    </span>
  );
}
