import type { EmailMessage } from "./transport";

/**
 * Verification and password-reset emails (ADR-066 WP4), in English and Arabic.
 *
 * Written as a small inline-styled table rather than with the design tokens: email clients have no
 * CSS custom properties, no external stylesheets and no dark-mode variables, so the design system
 * cannot reach here. The brand colours are repeated as literals for that reason and that reason
 * only; they are the same values as `--brand-*` in tokens.css.
 */

export type EmailLocale = "en" | "ar";

const BRAND_TURQUOISE = "#2bcfce";
const BRAND_INK = "#111a1b";
const BRAND_MUTED = "#5b6a6b";
const BORDER = "#e3e6e6";
/** Matches `--auth-cta-surface`: brand orange darkened until white text passes AA. */
const CTA = "#c04323";

/** Everything interpolated into the HTML goes through this. A name is user-controlled text. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Refuses any link that is not http(s). The URL is built by better-auth from our own base URL, so
 * this is a guard against a misconfigured base rather than against user input — but an email is
 * the one place a `javascript:` or `data:` link would be most damaging, so it is checked anyway.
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

interface Copy {
  subject: string;
  preheader: string;
  greeting: (name: string) => string;
  body: string;
  action: string;
  fallback: string;
  ignore: string;
  expires: string;
}

const VERIFY: Record<EmailLocale, Copy> = {
  en: {
    subject: "Verify your email for Wakeelk",
    preheader: "One tap confirms your address and finishes setting up your account.",
    greeting: (name) => `Hello ${name},`,
    body: "Confirm this address so we know we can reach you about your Wakeelk account.",
    action: "Verify email",
    fallback: "If the button does not work, copy this link into your browser:",
    ignore: "If you did not create a Wakeelk account, you can ignore this email.",
    expires: "This link works once and expires in one hour.",
  },
  ar: {
    subject: "تأكيد بريدك الإلكتروني في وكيلك",
    preheader: "نقرة واحدة تؤكد عنوانك وتكمل إعداد حسابك.",
    greeting: (name) => `مرحبًا ${name}،`,
    body: "أكّد هذا العنوان حتى نتمكن من التواصل معك بشأن حسابك في وكيلك.",
    action: "تأكيد البريد الإلكتروني",
    fallback: "إذا لم يعمل الزر، انسخ هذا الرابط إلى متصفحك:",
    ignore: "إذا لم تنشئ حسابًا في وكيلك، يمكنك تجاهل هذه الرسالة.",
    expires: "يعمل هذا الرابط مرة واحدة وتنتهي صلاحيته خلال ساعة.",
  },
};

const RESET: Record<EmailLocale, Copy> = {
  en: {
    subject: "Reset your Wakeelk password",
    preheader: "Choose a new password for your Wakeelk account.",
    greeting: (name) => `Hello ${name},`,
    body: "Someone asked to reset the password for this account. If that was you, choose a new one.",
    action: "Choose a new password",
    fallback: "If the button does not work, copy this link into your browser:",
    ignore: "If you did not ask for this, you can ignore this email. Your password stays as it is.",
    expires: "This link works once and expires in one hour.",
  },
  ar: {
    subject: "إعادة تعيين كلمة المرور في وكيلك",
    preheader: "اختر كلمة مرور جديدة لحسابك في وكيلك.",
    greeting: (name) => `مرحبًا ${name}،`,
    body: "طلب أحدهم إعادة تعيين كلمة المرور لهذا الحساب. إذا كنت أنت، اختر كلمة مرور جديدة.",
    action: "اختيار كلمة مرور جديدة",
    fallback: "إذا لم يعمل الزر، انسخ هذا الرابط إلى متصفحك:",
    ignore: "إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة. ستبقى كلمة مرورك كما هي.",
    expires: "يعمل هذا الرابط مرة واحدة وتنتهي صلاحيته خلال ساعة.",
  },
};

function render(copy: Copy, name: string, url: string, locale: EmailLocale): EmailMessage {
  const safeUrl = assertSafeLink(url);
  const dir = locale === "ar" ? "rtl" : "ltr";
  const align = locale === "ar" ? "right" : "left";
  const font =
    locale === "ar"
      ? "'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif"
      : "'Plus Jakarta Sans', 'Segoe UI', Helvetica, Arial, sans-serif";
  const u = escapeHtml(safeUrl);

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(copy.subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f6f6;font-family:${font};color:${BRAND_INK};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(copy.preheader)}</span>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${BORDER};border-radius:14px;">
<tr><td style="padding:32px;text-align:${align};">
<p style="margin:0 0 4px;font-size:20px;font-weight:600;color:${BRAND_INK};">وكيلك</p>
<p style="margin:0 0 24px;font-size:14px;font-weight:600;letter-spacing:-0.01em;color:${BRAND_MUTED};">Wakeelk</p>
<div style="width:40px;height:3px;background:${BRAND_TURQUOISE};border-radius:999px;margin:0 0 24px;"></div>
<p style="margin:0 0 12px;font-size:16px;">${escapeHtml(copy.greeting(name))}</p>
<p style="margin:0 0 24px;font-size:15px;line-height:24px;color:${BRAND_MUTED};">${escapeHtml(copy.body)}</p>
<a href="${u}" style="display:inline-block;padding:12px 24px;background:${CTA};color:#ffffff;text-decoration:none;border-radius:8px;font-size:15px;font-weight:600;">${escapeHtml(copy.action)}</a>
<p style="margin:24px 0 8px;font-size:13px;color:${BRAND_MUTED};">${escapeHtml(copy.fallback)}</p>
<p style="margin:0 0 24px;font-size:13px;word-break:break-all;"><a href="${u}" style="color:${BRAND_INK};">${u}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:${BRAND_MUTED};">${escapeHtml(copy.expires)}</p>
<p style="margin:0;font-size:13px;color:${BRAND_MUTED};">${escapeHtml(copy.ignore)}</p>
</td></tr></table>
</body></html>`;

  const text = [
    copy.greeting(name),
    "",
    copy.body,
    "",
    `${copy.action}: ${safeUrl}`,
    "",
    copy.expires,
    copy.ignore,
    "",
    "Wakeelk — وكيلك",
  ].join("\n");

  return { to: "", subject: copy.subject, html, text };
}

export interface TemplateInput {
  to: string;
  name: string;
  url: string;
  locale: EmailLocale;
}

export function verificationEmail({ to, name, url, locale }: TemplateInput): EmailMessage {
  return { ...render(VERIFY[locale], name, url, locale), to };
}

export function passwordResetEmail({ to, name, url, locale }: TemplateInput): EmailMessage {
  return { ...render(RESET[locale], name, url, locale), to };
}

/** Falls back to English for anything we have no catalogue for. */
export function emailLocale(value: string | undefined): EmailLocale {
  return value === "ar" ? "ar" : "en";
}
