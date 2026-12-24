import type { Locale } from "../i18n";

/**
 * The home hero's words (owner, 2026-12-24). The film under them has its own file, home-film.ts. Each
 * edition speaks its own language only.
 */
export type ChannelLogo = "whatsapp" | "instagram" | "messenger";

export interface HeroCopy {
  pill: string;
  /** Two halves, one line each where they fit. */
  title: [string, string];
  lead: string;
  note: string;
}

export const homeHero: Record<Locale, HeroCopy> = {
  en: {
    pill: "Vibe your AI agent",
    title: ["Customers ask.", "Your AI agent gets it done."],
    lead: "Give Wakeelk your website and files, and it builds your AI agent. The agent answers on WhatsApp, Instagram, Messenger and your site, works inside your systems, and shares one inbox with your team.",
    note: "In private preview. We set it up with you.",
  },
  ar: {
    pill: "اصنع وكيلك الذكي",
    title: ["عميلك يطلب،", "ووكيلك يُنجز"],
    lead: "أعطِ المنصة موقعك وملفاتك، فتبني لك وكيل ذكاء اصطناعي يرد على واتساب وإنستجرام وماسنجر وموقعك، وينفّذ داخل أنظمتك، ويعمل مع فريقك في صندوق وارد واحد.",
    note: "في مرحلة المعاينة الخاصة، ونجهّزه معك خطوة بخطوة.",
  },
};

/** The strip under the hero: connection options, never customers. */
export const STRIP = [
  "whatsapp",
  "instagram",
  "messenger",
  "telegram",
  "respond-io",
  "chatwoot",
  "salla",
  "shopify",
  "odoo",
  "erpnext",
  "hubspot",
  "salesforce",
  "zoho-crm",
  "microsoft-dynamics",
  "slack",
  "google-sheets",
] as const;
