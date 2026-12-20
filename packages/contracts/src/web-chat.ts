import { z } from "zod";
import { BotId, ChannelId } from "./common";

/**
 * The website chat widget's settings (ADR-123 §2, ADR-124 §1). They live in the `web_chat` channel's
 * `settings` JSON next to keys the widget does not own (`origins`, `desk`), so a save replaces only
 * the keys listed in `WIDGET_KEYS`. The widget reads them with `widgetSettings()` in `apps/channels`;
 * these schemas are what the API accepts, with the same limits.
 */

const Text = (max: number) => z.string().trim().min(1).max(max);
const Patterns = z.array(z.string().trim().min(1).max(200)).max(20);
const HttpsLink = z.url({ protocol: /^https$/ }).max(1000);

const PopupWords = z.object({
  text: Text(500).optional(),
  ask: Text(500).optional(),
  askLabel: Text(60).optional(),
  linkLabel: Text(60).optional(),
  codeLabel: Text(60).optional(),
});

/**
 * A popup ("teaser"): a short bubble beside the launcher that changes with the page. The business's
 * own words, drawn with `textContent` only: `**bold**` and line breaks are the only formatting. A
 * popup can open the chat with a prepared question, open one https link, or copy a code.
 */
export const WidgetPopup = z.object({
  /** Shown first, before page-targeted and general popups. */
  priority: z.boolean().optional(),
  /** The bubble text; `{{course}}` becomes the course name on a course page. */
  text: Text(500),
  /** Sent to the chat as the visitor's message when they press the ask button. */
  ask: Text(500).optional(),
  askLabel: Text(60).optional(),
  link: HttpsLink.optional(),
  linkLabel: Text(60).optional(),
  code: Text(40).optional(),
  codeLabel: Text(60).optional(),
  /** Shown when the address (host + path + query) contains one of these. */
  showOn: Patterns.optional(),
  /** Hidden when the address contains one of these; wins over every show rule. */
  excludeOn: Patterns.optional(),
  /** Shown when the page has an element matching this CSS selector. */
  showOnSelector: Text(300).optional(),
  excludeOnSelector: Text(300).optional(),
  showOnHome: z.boolean().optional(),
  /** Shown when the page title, an h1 or the breadcrumb contains one of these. */
  showOnText: Patterns.optional(),
  /** Only for visitors who are not signed in to the site, or only for those who are. */
  guestOnly: z.boolean().optional(),
  loggedInOnly: z.boolean().optional(),
  /** ISO dates: outside this window the popup is not shown. */
  activeFrom: z.string().max(40).optional(),
  activeUntil: z.string().max(40).optional(),
  /** The same popup on an English page. */
  en: PopupWords.optional(),
});
export type WidgetPopup = z.infer<typeof WidgetPopup>;

export const MAX_WIDGET_POPUPS = 30;
export const MAX_WIDGET_STARTERS = 4;

const isoDate = (v: string) => !Number.isNaN(Date.parse(v)) && /^\d{4}-\d{2}-\d{2}/.test(v);

/**
 * A popup as the API saves it: the reader's schema plus what the reader only tolerates. Dates must be
 * ISO and in order, and a popup cannot be for guests only and signed-in visitors only at once.
 */
export const SavedWidgetPopup = WidgetPopup.superRefine((p, ctx) => {
  if (p.activeFrom !== undefined && !isoDate(p.activeFrom))
    ctx.addIssue({ code: "custom", path: ["activeFrom"], message: "Use a date like 2026-12-31" });
  if (p.activeUntil !== undefined && !isoDate(p.activeUntil))
    ctx.addIssue({ code: "custom", path: ["activeUntil"], message: "Use a date like 2026-12-31" });
  if (
    p.activeFrom !== undefined &&
    p.activeUntil !== undefined &&
    isoDate(p.activeFrom) &&
    isoDate(p.activeUntil) &&
    Date.parse(p.activeFrom) >= Date.parse(p.activeUntil)
  )
    ctx.addIssue({ code: "custom", path: ["activeUntil"], message: "End the window after it starts" });
  if (p.guestOnly && p.loggedInOnly)
    ctx.addIssue({ code: "custom", path: ["loggedInOnly"], message: "Choose guests or signed-in visitors, not both" });
});

/** The widget keys of a `web_chat` channel's settings. Every field is optional: absent means the default. */
export const WebChatWidget = z.strictObject({
  title: Text(60).optional(),
  subtitle: z.string().trim().max(80).optional(),
  greeting: z.string().trim().max(300).optional(),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #2bcfce")
    .optional(),
  /** The brand's second colour (ADR-125): the send button and a popup's main button. */
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #ec4d25")
    .optional(),
  /** Light or dark panel (ADR-125). */
  theme: z.enum(["light", "dark"]).optional(),
  language: z.enum(["ar", "en"]).optional(),
  avatarUrl: z.union([HttpsLink.max(500), z.literal("")]).optional(),
  starters: z.array(Text(80)).max(MAX_WIDGET_STARTERS).optional(),
  cardLinkLabel: z.string().trim().max(40).optional(),
  position: z.enum(["left", "right"]).optional(),
  popups: z.array(SavedWidgetPopup).max(MAX_WIDGET_POPUPS).optional(),
  popupDelayMs: z.number().int().min(0).max(120_000).optional(),
  popupRotateMs: z.number().int().min(3_000).max(120_000).optional(),
  courseNameSelector: z.string().trim().max(200).optional(),
});
export type WebChatWidget = z.infer<typeof WebChatWidget>;

/**
 * ADR-125: a picture uploaded in the Studio, kept in the channel's settings (not a widget key, so a
 * widget save leaves it alone) and served by the channels service at `avatar/<hash>.<ext>`. The
 * Studio sends it already cut to a small square, so it stays a few kilobytes.
 */
export const AVATAR_MIMES = ["image/png", "image/jpeg", "image/webp"] as const;
export const AVATAR_EXT: Record<(typeof AVATAR_MIMES)[number], string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
export const MAX_AVATAR_BYTES = 256 * 1024;
export const AvatarImage = z.object({
  hash: z.string().regex(/^[0-9a-f]{16}$/),
  mime: z.enum(AVATAR_MIMES),
  data: z.string().max(Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 4),
});
export type AvatarImage = z.infer<typeof AvatarImage>;

/** The Studio's upload: the picture's type and its bytes in base64. */
export const AvatarUpload = z.strictObject({
  mime: z.enum(AVATAR_MIMES),
  data: z
    .string()
    .min(1)
    .max(Math.ceil((MAX_AVATAR_BYTES * 4) / 3) + 4 + 1024),
});
export type AvatarUpload = z.infer<typeof AvatarUpload>;
export const AvatarUploaded = z.object({ avatarUrl: z.string() });
export type AvatarUploaded = z.infer<typeof AvatarUploaded>;

/** The keys a widget save owns. Anything else in the channel's settings is kept as it is. */
export const WIDGET_KEYS = Object.keys(WebChatWidget.shape) as (keyof WebChatWidget)[];

/** What the Studio reads: the stored widget keys, where the script is, and whether identity is set up. */
export const WebChatWidgetView = z.object({
  channelId: ChannelId,
  botId: BotId.nullable(),
  /** The stored widget keys as they are; the Studio shows the widget's defaults for absent ones. */
  settings: z.record(z.string(), z.json()),
  /** The script a site embeds. */
  scriptUrl: z.string(),
  /** A page of its own with the chat filling it, to share as a link (ADR-125). */
  pageUrl: z.string(),
  /** Websites allowed to open a session; empty allows none (ADR-129, closed by default). */
  origins: z.array(z.string()),
  /** Whether a site identity secret is set (ADR-123 §3); the secret itself is never read back. */
  hasIdentitySecret: z.boolean(),
  /** The same value as the `ETag` header. */
  etag: z.string(),
});
export type WebChatWidgetView = z.infer<typeof WebChatWidgetView>;

/** A new identity secret, shown once. */
export const IdentitySecretCreated = z.object({ identitySecret: z.string() });
export type IdentitySecretCreated = z.infer<typeof IdentitySecretCreated>;

/** Picks the widget keys out of a channel's settings, dropping everything the widget does not own. */
export function widgetKeysOf(settings: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of WIDGET_KEYS) if (settings[key] !== undefined) out[key] = settings[key];
  return out;
}

/** Puts a saved widget into a channel's settings: the widget keys are replaced, the rest kept. */
export function mergeWidget(settings: Record<string, unknown>, widget: WebChatWidget): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) if (!(WIDGET_KEYS as string[]).includes(key)) out[key] = value;
  for (const [key, value] of Object.entries(widget)) if (value !== undefined) out[key] = value;
  return out;
}

/** JSON with object keys sorted, so the same widget always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** "Draft popups with AI" (ADR-124 §4): the request. The widget's own language is used when absent. */
export const PopupDraftRequest = z.strictObject({ language: z.enum(["ar", "en"]).optional() });
export type PopupDraftRequest = z.infer<typeof PopupDraftRequest>;

/** Proposed popups with the model's reason for each, for the builder to review. Nothing is saved. */
export const PopupDraftResponse = z.object({
  popups: z.array(z.object({ popup: WidgetPopup, why: z.string() })),
  notes: z.string(),
  /** How many of the agent's site pages the draft read. */
  pagesRead: z.number().int().nonnegative(),
});
export type PopupDraftResponse = z.infer<typeof PopupDraftResponse>;

/** The channel's popups, each checked on its own: one bad entry is dropped, not the whole list. */
export function widgetPopups(value: unknown): WidgetPopup[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_WIDGET_POPUPS).flatMap((p) => {
    const parsed = WidgetPopup.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
}

/** The widget's settings as it draws them: every key present, with its default. */
export interface WidgetSettings {
  title: string;
  subtitle: string;
  greeting: string;
  color: string;
  /** The brand's second colour, for what should catch the eye (ADR-125). */
  accent: string;
  theme: "light" | "dark";
  lang: "ar" | "en";
  /** An https picture for the header and the launcher; a drawn chat icon without one. */
  avatarUrl: string;
  /** Up to four suggestions shown before the first message. */
  starters: string[];
  /** Replaces a card link labelled with a bare site name ("example.com"). */
  cardLinkLabel: string;
  /** The bubble beside the launcher (ADR-123 §2), with when it first shows and how often it changes. */
  popups: WidgetPopup[];
  popupDelayMs: number;
  popupRotateMs: number;
  /** Where a course page keeps the course name, for `{{course}}`; the page title without one. */
  courseNameSelector: string;
  /** Which corner the launcher sits in; by default the reading side's end (left for Arabic). */
  position: "left" | "right";
}

/** Wakeelk's own turquoise and orange (design system §2), until the business sets its own. */
export const DEFAULT_WIDGET_COLOR = "#2bcfce";
export const DEFAULT_WIDGET_ACCENT = "#ec4d25";
export const DEFAULT_POPUP_DELAY_MS = 3500;
export const DEFAULT_POPUP_ROTATE_MS = 9000;

/**
 * Reads the widget settings from a channel's stored settings, with safe defaults. The one function
 * the widget script and the Studio's live preview both use (ADR-124 §3), so they draw the same thing.
 */
export function widgetSettings(s: Record<string, unknown>): WidgetSettings {
  const text = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
  const ms = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
  const hex = (v: unknown, fallback: string) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback);
  const avatar = text(s["avatarUrl"], 500);
  return {
    title: text(s["title"], 60, "Chat") || "Chat",
    subtitle: text(s["subtitle"], 80),
    greeting: text(s["greeting"], 300),
    color: hex(s["color"], DEFAULT_WIDGET_COLOR),
    accent: hex(s["accentColor"], DEFAULT_WIDGET_ACCENT),
    theme: s["theme"] === "dark" ? "dark" : "light",
    lang: s["language"] === "en" ? "en" : "ar",
    avatarUrl: /^https:\/\/\S+$/.test(avatar) ? avatar : "",
    starters: (Array.isArray(s["starters"]) ? s["starters"] : [])
      .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 80))
      .slice(0, MAX_WIDGET_STARTERS),
    cardLinkLabel: text(s["cardLinkLabel"], 40),
    popups: widgetPopups(s["popups"]),
    popupDelayMs: ms(s["popupDelayMs"], DEFAULT_POPUP_DELAY_MS, 0, 120_000),
    popupRotateMs: ms(s["popupRotateMs"], DEFAULT_POPUP_ROTATE_MS, 3000, 120_000),
    courseNameSelector: text(s["courseNameSelector"], 200),
    position:
      s["position"] === "right" || s["position"] === "left" ? s["position"] : s["language"] === "en" ? "right" : "left",
  };
}
