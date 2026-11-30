import { type EmailLocale, escapeHtml, renderHtml, renderText } from "./layout";
import type { EmailMessage } from "./transport";

/**
 * The account emails Wakeelk actually sends (ADR-066 §2.3–2.4): confirm an address, and reset a
 * password. There are exactly two, because exactly two are implemented — nothing here announces a
 * sign-in from a new device or a change to two-factor, because the product does not send those,
 * and an email template is a promise that something will arrive.
 *
 * Every message says the same five things: why it arrived, what to do, how long the link lasts,
 * what to do if it was not you, and the link in full for when the button cannot be used.
 */

export type { EmailLocale } from "./layout";
export { assertSafeLink, escapeHtml } from "./layout";

/** One hour, matching `LINK_TTL_SECONDS` in auth.ts. Stated because a vague promise is worse. */
const EXPIRY_HOURS = 1;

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
    subject: "Confirm your email address",
    preheader: "One link confirms your address and finishes setting up your account.",
    greeting: (name) => `Hello ${name},`,
    body: "You are receiving this because this address was used to create a Wakeelk account. Confirm it so we can reach you about that account.",
    action: "Confirm email address",
    fallback: "If the button does not work, copy this link into your browser:",
    ignore: "If you did not create a Wakeelk account, ignore this email and nothing will happen.",
    expires: `This link works once and expires ${EXPIRY_HOURS} hour after it was sent.`,
  },
  ar: {
    subject: "أكّد عنوان بريدك الإلكتروني",
    preheader: "رابط واحد يؤكد عنوانك ويكمل إعداد حسابك.",
    greeting: (name) => `مرحبًا ${name}،`,
    body: "وصلتك هذه الرسالة لأن هذا العنوان استُخدم لإنشاء حساب في وكيلك. أكّده حتى نتمكن من مراسلتك بشأن الحساب.",
    action: "تأكيد عنوان البريد",
    fallback: "إذا لم يعمل الزر، انسخ هذا الرابط إلى متصفحك:",
    ignore: "إذا لم تنشئ حسابًا في وكيلك، تجاهل هذه الرسالة ولن يحدث شيء.",
    expires: `يعمل هذا الرابط مرة واحدة وتنتهي صلاحيته بعد ساعة واحدة من إرساله.`,
  },
};

const RESET: Record<EmailLocale, Copy> = {
  en: {
    subject: "Reset your password",
    preheader: "Choose a new password for your Wakeelk account.",
    greeting: (name) => `Hello ${name},`,
    body: "You are receiving this because someone asked to reset the password for this Wakeelk account. If that was you, choose a new password.",
    action: "Choose a new password",
    fallback: "If the button does not work, copy this link into your browser:",
    ignore: "If you did not ask for this, ignore this email. Your password stays as it is until you use this link.",
    expires: `This link works once and expires ${EXPIRY_HOURS} hour after it was sent.`,
  },
  ar: {
    subject: "إعادة تعيين كلمة المرور",
    preheader: "اختر كلمة مرور جديدة لحسابك في وكيلك.",
    greeting: (name) => `مرحبًا ${name}،`,
    body: "وصلتك هذه الرسالة لأن أحدهم طلب إعادة تعيين كلمة المرور لهذا الحساب في وكيلك. إذا كنت أنت، اختر كلمة مرور جديدة.",
    action: "اختيار كلمة مرور جديدة",
    fallback: "إذا لم يعمل الزر، انسخ هذا الرابط إلى متصفحك:",
    ignore: "إذا لم تطلب ذلك، تجاهل هذه الرسالة. ستبقى كلمة مرورك كما هي حتى تستخدم هذا الرابط.",
    expires: `يعمل هذا الرابط مرة واحدة وتنتهي صلاحيته بعد ساعة واحدة من إرساله.`,
  },
};

export interface TemplateInput {
  to: string;
  name: string;
  url: string;
  locale: EmailLocale;
  /** Absolute https URL of the approved mark. Omitted, the header is the wordmark alone. */
  logoUrl?: string | undefined;
}

function build(copy: Copy, input: TemplateInput): EmailMessage {
  const layout = {
    locale: input.locale,
    subject: copy.subject,
    preheader: copy.preheader,
    logoUrl: input.logoUrl,
    paragraphs: [copy.greeting(input.name), copy.body],
    action: { label: copy.action, url: input.url },
    fallbackLabel: copy.fallback,
    notes: [copy.expires, copy.ignore],
  };
  return { to: input.to, subject: copy.subject, html: renderHtml(layout), text: renderText(layout) };
}

export function verificationEmail(input: TemplateInput): EmailMessage {
  return build(VERIFY[input.locale], input);
}

export function passwordResetEmail(input: TemplateInput): EmailMessage {
  return build(RESET[input.locale], input);
}

export function emailLocale(value: string | undefined): EmailLocale {
  return value === "ar" ? "ar" : "en";
}
