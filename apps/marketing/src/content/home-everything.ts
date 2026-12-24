import type { Locale } from "../i18n";
import type { Tint } from "./home-film";

/**
 * The feature grid (owner, 2026-12-24). Every cell is a thing the product does today; the wording follows
 * claims.ts and the feature matrix in docs/marketing/feature-claims.md.
 */
export type CellIcon =
  | { logo: string }
  | {
      icon:
        | "globe"
        | "takeover"
        | "approve"
        | "team"
        | "file"
        | "link"
        | "table"
        | "search"
        | "quote"
        | "test"
        | "versions"
        | "runs"
        | "evals"
        | "mail"
        | "calendar"
        | "mcp"
        | "api"
        | "webhook"
        | "note"
        | "snooze"
        | "followup"
        | "roles"
        | "audit"
        | "usage"
        | "model"
        | "sandbox";
      tint: Tint;
    };

/** [icon, English, Arabic], in reading order around the four big tiles. */
const CELLS: readonly (readonly [CellIcon, string, string])[] = [
  [{ icon: "sandbox", tint: "ink" }, "Sandboxed code", "كود معزول"],
  [{ icon: "file", tint: "orange" }, "Files", "الملفات"],
  [{ logo: "whatsapp" }, "WhatsApp", "واتساب"],
  [{ logo: "instagram" }, "Instagram", "إنستجرام"],
  [{ logo: "messenger" }, "Messenger", "ماسنجر"],
  [{ icon: "globe", tint: "blue" }, "Website chat", "دردشة الموقع"],
  [{ icon: "approve", tint: "turquoise" }, "Approvals", "الموافقات"],
  [{ icon: "roles", tint: "ink" }, "Roles", "الصلاحيات"],
  [{ icon: "api", tint: "blue" }, "Your APIs", "واجهات أنظمتك"],
  [{ icon: "team", tint: "turquoise" }, "Specialist agents", "وكلاء متخصصون"],
  [{ icon: "takeover", tint: "orange" }, "Team takeover", "استلام الفريق"],
  [{ icon: "usage", tint: "blue" }, "Usage", "الاستهلاك"],
  [{ icon: "link", tint: "orange" }, "Web pages", "صفحات الويب"],
  [{ icon: "search", tint: "blue" }, "Arabic search", "بحث عربي"],
  [{ icon: "note", tint: "turquoise" }, "Private notes", "ملاحظات خاصة"],
  [{ icon: "audit", tint: "ink" }, "Audit log", "سجل التدقيق"],
  [{ icon: "webhook", tint: "turquoise" }, "Webhooks", "إشعارات برمجية"],
  [{ icon: "table", tint: "orange" }, "Tables", "الجداول"],
  [{ icon: "snooze", tint: "blue" }, "Snooze", "التأجيل"],
  [{ icon: "model", tint: "orange" }, "Model choice", "اختيار النموذج"],
  [{ icon: "mcp", tint: "ink" }, "MCP servers", "خوادم MCP"],
  [{ icon: "quote", tint: "turquoise" }, "Answer sources", "مصادر الإجابة"],
  [{ icon: "followup", tint: "orange" }, "Follow-ups", "المتابعة"],
  [{ icon: "evals", tint: "blue" }, "Evaluations", "التقييمات"],
  [{ icon: "versions", tint: "ink" }, "Versions", "الإصدارات"],
  [{ logo: "zoho-crm" }, "Zoho CRM", "Zoho CRM"],
  [{ logo: "odoo" }, "Odoo", "Odoo"],
  [{ logo: "google-sheets" }, "Google Sheets", "Google Sheets"],
  [{ icon: "mail", tint: "orange" }, "Email", "البريد"],
  [{ icon: "calendar", tint: "blue" }, "Invitations", "دعوات المواعيد"],
  [{ icon: "runs", tint: "turquoise" }, "Run traces", "سجل الخطوات"],
  [{ icon: "test", tint: "ink" }, "Test chat", "محادثة تجريبية"],
];

export type BigTile = "agents" | "inbox" | "deals" | "knowledge";

export interface EverythingCopy {
  title: string;
  lead: string;
  tiles: Record<BigTile, string>;
  prompt: string;
  build: string;
}

export const everything: Record<Locale, EverythingCopy> = {
  en: {
    title: "Everything your agent needs, in one place",
    lead: "Build it, connect it, watch it work and sell with it. One platform and one bill, with the AI models included.",
    tiles: { agents: "Agents", inbox: "Inbox", deals: "Deals", knowledge: "Knowledge" },
    prompt: "Answer from our files, quote our prices and open a deal for big requests",
    build: "Build",
  },
  ar: {
    title: "كل ما يحتاجه وكيلك في مكان واحد",
    lead: "ابنِه، واربطه بقنواتك، وتابع عمله، وبِع من خلاله. منصة واحدة وفاتورة واحدة، تشمل نماذج الذكاء الاصطناعي.",
    tiles: { agents: "الوكلاء", inbox: "الوارد", deals: "الصفقات", knowledge: "المعرفة" },
    prompt: "أجب من ملفاتنا، واذكر أسعارنا، وافتح صفقة للطلبات الكبيرة",
    build: "ابنِ",
  },
};

export const cells = (l: Locale) => CELLS.map(([icon, en, ar]) => ({ icon, name: l === "ar" ? ar : en }));
