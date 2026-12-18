import { z } from "zod";

/**
 * ADR-123 §2: the web chat's popups ("teasers"), a short bubble beside the launcher that changes
 * with the page. They are the business's own words, stored on the channel and drawn with
 * `textContent` only: `**bold**` and line breaks are the only formatting. A popup can open the chat
 * with a prepared question, open one https link, or copy a code.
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

/** The channel's popups, each checked on its own: one bad entry is dropped, not the whole list. */
export function widgetPopups(value: unknown): WidgetPopup[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_WIDGET_POPUPS).flatMap((p) => {
    const parsed = WidgetPopup.safeParse(p);
    return parsed.success ? [parsed.data] : [];
  });
}
