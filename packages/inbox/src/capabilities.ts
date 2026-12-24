import type { ChannelKind, WindowState } from "@wakeel/contracts";

/**
 * What each channel kind allows (ADR-114 §5). The inbox core reads this and never branches on the
 * kind itself. Hours are the free-reply window after the customer's last message; `tagHours` is the
 * longer window in which only a human agent tag may be used (Messenger and Instagram).
 */
export interface Capabilities {
  windowHours: number | null;
  tagHours: number | null;
  /** Free text outside the window needs an approved template. */
  templates: boolean;
  maxTextLength: number;
  receipts: "none" | "delivered" | "read";
  media: readonly ("image" | "video" | "audio" | "file" | "location")[];
  /** Text can travel under a file. Without it the text is its own message (ADR-133 §2). */
  captions: boolean;
}

export const CAPABILITIES: Record<ChannelKind, Capabilities> = {
  whatsapp: {
    windowHours: 24,
    tagHours: null,
    templates: true,
    maxTextLength: 4096,
    receipts: "read",
    media: ["image", "video", "audio", "file", "location"],
    captions: true,
  },
  messenger: {
    windowHours: 24,
    tagHours: 24 * 7,
    templates: false,
    maxTextLength: 2000,
    receipts: "read",
    media: ["image", "video", "audio", "file"],
    captions: false,
  },
  instagram: {
    windowHours: 24,
    tagHours: 24 * 7,
    templates: false,
    maxTextLength: 1000,
    receipts: "read",
    media: ["image", "video", "audio", "file"],
    captions: false,
  },
  telegram: {
    windowHours: null,
    tagHours: null,
    templates: false,
    maxTextLength: 4096,
    receipts: "none",
    media: ["image", "video", "audio", "file", "location"],
    captions: true,
  },
  email: {
    windowHours: null,
    tagHours: null,
    templates: false,
    maxTextLength: 20000,
    receipts: "none",
    media: ["image", "file"],
    captions: true,
  },
  web_chat: {
    windowHours: null,
    tagHours: null,
    templates: false,
    maxTextLength: 4096,
    receipts: "read",
    media: ["image", "file"],
    captions: true,
  },
  simulator: {
    windowHours: null,
    tagHours: null,
    templates: false,
    maxTextLength: 4096,
    receipts: "read",
    media: ["image", "file"],
    captions: true,
  },
  custom: {
    windowHours: null,
    tagHours: null,
    templates: false,
    maxTextLength: 20000,
    receipts: "delivered",
    media: ["image", "video", "audio", "file", "location"],
    captions: true,
  },
};

const HOUR_MS = 3_600_000;

/**
 * Whether a free-text reply may go now. `none`: the channel has no window. `open`: inside it.
 * `tag`: past it but inside the human-agent window. `closed`: only a template (or nothing) may go.
 */
export function windowFor(
  kind: ChannelKind,
  lastInboundAt: Date | null,
  now: Date,
): { state: WindowState; closesAt: Date | null } {
  const caps = CAPABILITIES[kind];
  if (caps.windowHours === null) return { state: "none", closesAt: null };
  if (lastInboundAt === null) return { state: "closed", closesAt: null };
  const closesAt = new Date(lastInboundAt.getTime() + caps.windowHours * HOUR_MS);
  if (now < closesAt) return { state: "open", closesAt };
  if (caps.tagHours !== null && now < new Date(lastInboundAt.getTime() + caps.tagHours * HOUR_MS)) {
    return { state: "tag", closesAt: new Date(lastInboundAt.getTime() + caps.tagHours * HOUR_MS) };
  }
  return { state: "closed", closesAt };
}

/** Whether the window closes within `hours`, for the "window closing" view. */
export function closesWithin(kind: ChannelKind, lastInboundAt: Date | null, now: Date, hours: number): boolean {
  const w = windowFor(kind, lastInboundAt, now);
  return w.state === "open" && w.closesAt !== null && w.closesAt.getTime() - now.getTime() <= hours * HOUR_MS;
}
