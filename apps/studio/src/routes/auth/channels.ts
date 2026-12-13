import { CHANNEL_MARKS, type ChannelMark } from "./channel-marks";

/**
 * The row the brand panel's marquee shows (ADR-100), in this order. Only channels the public
 * integrations directory lists (apps/marketing/src/content/integrations.ts): a Wakeelk agent answers
 * on them through an inbox or provider that calls the Bridge API, Chatwoot being the ready one.
 * Website chat has no brand mark of its own (Wakeelk has no widget; it is the inbox's), so it is
 * drawn with a chat icon and its name is translated.
 */
export type ChannelItem = { readonly kind: "mark"; readonly mark: ChannelMark } | { readonly kind: "web-chat" };

export const CHANNEL_ROW: readonly ChannelItem[] = [
  { kind: "mark", mark: CHANNEL_MARKS.whatsapp },
  { kind: "mark", mark: CHANNEL_MARKS.instagram },
  { kind: "mark", mark: CHANNEL_MARKS.messenger },
  { kind: "mark", mark: CHANNEL_MARKS.telegram },
  { kind: "web-chat" },
  { kind: "mark", mark: CHANNEL_MARKS.viber },
  { kind: "mark", mark: CHANNEL_MARKS.chatwoot },
];
