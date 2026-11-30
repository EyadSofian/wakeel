/**
 * The shared shell every Wakeelk account email is built from.
 *
 * Email is not the web. There is no stylesheet, no flexbox or grid, no custom font in Outlook, and
 * a good share of recipients read with images switched off. So: tables for structure, every style
 * inline, a stack that falls back to fonts the client already has, and nothing that only works when
 * the images load. What is here is the frame — the header, the button, the fallback link and the
 * footer — and each message supplies only its own words.
 */

export type EmailLocale = "en" | "ar";

/**
 * The palette, as hex, because an email client will not resolve a custom property.
 *
 * These are the design system's own values. The call to action is the darker orange rather than
 * `--brand-orange` itself: white text on `#EC4D25` is 3.71:1, below AA, and no amount of good
 * intentions in an inbox makes that readable.
 */
export const EMAIL_COLOURS = {
  turquoise: "#2BCFCE",
  orange: "#EC4D25",
  cta: "#C04323",
  ink: "#111A1B",
  muted: "#5B6A6B",
  border: "#E3E6E6",
  page: "#FAFAFA",
  surface: "#FFFFFF",
} as const;

/**
 * Font stacks matching the product (ADR-065), each ending in something every client has.
 *
 * No web font is loaded. Gmail strips `@font-face` and Outlook ignores it, so a message that
 * depends on one renders in whatever the client substitutes — usually Times. Naming the real font
 * first means it is used where it happens to be installed, and the fallback is deliberate
 * everywhere else.
 */
const FONT = {
  en: "'Plus Jakarta Sans','Segoe UI',Helvetica,Arial,sans-serif",
  ar: "'IBM Plex Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif",
} as const;

/** Escapes text for HTML. Every interpolated value passes through this exactly once. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Rejects anything that is not an http(s) URL.
 *
 * A link in an email is the one thing a recipient is asked to click, and these are built from
 * configuration. `javascript:` and `data:` never belong in one, so this refuses rather than
 * sanitises: a link that cannot be verified should stop the send, not go out half-cleaned.
 */
export function assertSafeLink(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("Email link is not a valid URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(`Email link must be http or https, got ${parsed.protocol}`);
  }
  return parsed.toString();
}

export interface LayoutInput {
  locale: EmailLocale;
  subject: string;
  /** The line a client shows beside the subject. Never repeat the subject in it. */
  preheader: string;
  /** The brand mark's absolute https URL, or undefined to render the wordmark alone. */
  logoUrl?: string | undefined;
  /** Blocks of body copy, already plain text; each becomes a paragraph. */
  paragraphs: string[];
  action: { label: string; url: string };
  fallbackLabel: string;
  /** Lines under the action: expiry, and what to do if this was not you. */
  notes: string[];
}

const BRAND_AR = "وكيلك";
const BRAND_EN = "Wakeelk";

/**
 * The header: the approved mark beside the bilingual lockup.
 *
 * The mark is an `img`, never a redraw, and it carries the brand name as its alt text so the
 * header still reads as Wakeelk with images turned off — which is how a sizeable share of people
 * will see it. Width and height are attributes as well as styles, so the row does not collapse
 * before the image arrives.
 */
function header(locale: EmailLocale, logoUrl: string | undefined): string {
  const align = locale === "ar" ? "right" : "left";
  const mark =
    logoUrl === undefined
      ? ""
      : `<td style="padding:0;vertical-align:middle;width:44px;"><img src="${escapeHtml(logoUrl)}" width="44" height="26" alt="${escapeHtml(BRAND_EN)}" style="display:block;width:44px;height:auto;border:0;outline:none;text-decoration:none;"></td>
      <td style="padding:0;width:12px;">&nbsp;</td>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr>
      ${mark}
      <td style="padding:0;vertical-align:middle;text-align:${align};">
        <div dir="rtl" lang="ar" style="margin:0;font-family:${FONT.ar};font-size:19px;line-height:26px;font-weight:700;color:${EMAIL_COLOURS.ink};">${escapeHtml(BRAND_AR)}</div>
        <div dir="ltr" lang="en" style="margin:0;font-family:${FONT.en};font-size:13px;line-height:18px;font-weight:600;color:${EMAIL_COLOURS.muted};">${escapeHtml(BRAND_EN)}</div>
      </td>
    </tr></table>`;
}

/**
 * The call to action, as a table rather than a styled anchor.
 *
 * Outlook's word-based renderer ignores padding on an inline element, which turns a padded link
 * into bare blue text in the middle of the message. A single-cell table with the padding on the
 * cell is the one construction that holds its shape everywhere.
 */
function button(label: string, url: string, locale: EmailLocale): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;"><tr>
      <td align="center" bgcolor="${EMAIL_COLOURS.cta}" style="border-radius:8px;">
        <a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 26px;font-family:${FONT[locale]};font-size:15px;line-height:20px;font-weight:600;color:#FFFFFF;text-decoration:none;border-radius:8px;">${escapeHtml(label)}</a>
      </td>
    </tr></table>`;
}

/** Renders the HTML half of a message. */
export function renderHtml(input: LayoutInput): string {
  const { locale } = input;
  const dir = locale === "ar" ? "rtl" : "ltr";
  const align = locale === "ar" ? "right" : "left";
  const font = FONT[locale];
  const url = assertSafeLink(input.action.url);
  const safeUrl = escapeHtml(url);

  const paragraphs = input.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-family:${font};font-size:15px;line-height:24px;color:${EMAIL_COLOURS.ink};">${escapeHtml(p)}</p>`,
    )
    .join("");
  const notes = input.notes
    .map(
      (n) =>
        `<p style="margin:0 0 8px;font-family:${font};font-size:13px;line-height:20px;color:${EMAIL_COLOURS.muted};">${escapeHtml(n)}</p>`,
    )
    .join("");

  return `<!doctype html>
<html lang="${locale}" dir="${dir}" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${EMAIL_COLOURS.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(input.preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:${EMAIL_COLOURS.page};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;background-color:${EMAIL_COLOURS.surface};border:1px solid ${EMAIL_COLOURS.border};border-radius:14px;">
<tr><td style="padding:28px 28px 0;text-align:${align};">${header(locale, input.logoUrl)}</td></tr>
<tr><td style="padding:20px 28px 0;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="40" style="width:40px;"><tr>
    <td style="height:3px;line-height:3px;font-size:0;background-color:${EMAIL_COLOURS.turquoise};border-radius:999px;">&nbsp;</td>
  </tr></table>
</td></tr>
<tr><td style="padding:20px 28px 0;text-align:${align};">${paragraphs}</td></tr>
<tr><td style="padding:4px 28px 0;text-align:${align};">${button(input.action.label, url, locale)}</td></tr>
<tr><td style="padding:22px 28px 0;text-align:${align};">
  <p style="margin:0 0 6px;font-family:${font};font-size:13px;line-height:20px;color:${EMAIL_COLOURS.muted};">${escapeHtml(input.fallbackLabel)}</p>
  <p style="margin:0;font-family:${font};font-size:13px;line-height:20px;word-break:break-all;"><a href="${safeUrl}" style="color:${EMAIL_COLOURS.ink};">${safeUrl}</a></p>
</td></tr>
<tr><td style="padding:22px 28px 28px;text-align:${align};">${notes}</td></tr>
</table>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;">
<tr><td style="padding:16px 28px 0;text-align:${align};">
  <p style="margin:0;font-family:${font};font-size:12px;line-height:18px;color:${EMAIL_COLOURS.muted};">${escapeHtml(BRAND_AR)} &middot; ${escapeHtml(BRAND_EN)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

/**
 * The plain-text half.
 *
 * Not an afterthought: it is what a text-only client shows, what some filters score, and what a
 * screen reader may read instead of the HTML. It carries the same words and the same single link.
 */
export function renderText(input: LayoutInput): string {
  const url = assertSafeLink(input.action.url);
  return [
    ...input.paragraphs,
    "",
    `${input.action.label}: ${url}`,
    "",
    ...input.notes,
    "",
    `${BRAND_AR} · ${BRAND_EN}`,
  ].join("\n");
}
