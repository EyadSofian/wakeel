import type { Locale } from "../i18n";

/**
 * The home hero (owner, 2026-12-11): the slogan, what Wakeelk does in one sentence, and the agent
 * at work in the middle of the tools it connects to. The conversation is an example, labelled as
 * one, with a fictional store; every line in it is something the product does today: answering in
 * Arabic and in English from the store's own files and naming the file it used. Arabic copy is
 * Modern Standard Arabic (owner, same night).
 */

export interface HeroBubble {
  from: "customer" | "agent";
  text: string;
  /** The file the answer came from, shown as a source chip. */
  source?: string;
  dir: "rtl" | "ltr";
}

export interface HeroContent {
  badge: string;
  badgeTag: string;
  /** The H1 on two lines; the second is in the accent colour. */
  titleTop: string;
  titleAccent: string;
  lead: string;
  sceneLabel: string;
  example: string;
  chatTitle: string;
  chatStatus: string;
  worksWith: string;
  bubbles: readonly HeroBubble[];
}

/** Same conversation on both locales: one agent answering in both languages is the point. */
const bubbles: readonly HeroBubble[] = [
  {
    from: "customer",
    text: "هل يتوفر الحذاء الأبيض بمقاس ٤٢؟ وكم تكلفة الشحن إلى المعادي؟",
    dir: "rtl",
  },
  {
    from: "agent",
    text: "نعم، المقاس ٤٢ متوفر. تكلفة الشحن إلى المعادي ٥٠ جنيهًا، ويصلك الطلب خلال يومين. هل أرسل إليك رابط الطلب؟",
    source: "سياسة-الشحن.pdf · ص ٢",
    dir: "rtl",
  },
  { from: "customer", text: "Do you ship to Riyadh too?", dir: "ltr" },
  {
    from: "agent",
    text: "Yes. Riyadh takes 4–6 working days and costs 35 SAR. Shall I add it to your order?",
    source: "shipping-policy.pdf · p. 3",
    dir: "ltr",
  },
];

export const hero: Record<Locale, HeroContent> = {
  en: {
    badge: "Customer agents for businesses that sell in Arabic and English",
    badgeTag: "Preview",
    titleTop: "Vibe your",
    titleAccent: "AI agent",
    lead: "Add your files or your website. Wakeelk builds an agent that answers your customers in Arabic and English from your own documents, and hands the chat to your team when it should.",
    sceneLabel:
      "Example: a store's agent answers an Arabic question and an English one from its shipping policy and names the file it used, surrounded by the tools it can connect to.",
    example: "Example",
    chatTitle: "Store assistant",
    chatStatus: "Answering from your files",
    worksWith:
      "Connects to WhatsApp, Meta, respond.io, Chatwoot, Salla, Zid, Shopify, Odoo, ERPNext, Microsoft Dynamics, Salesforce, HubSpot and Zoho CRM.",
    bubbles,
  },
  ar: {
    badge: "وكلاء خدمة عملاء للشركات التي تبيع بالعربية والإنجليزية",
    badgeTag: "معاينة",
    titleTop: "اصنع وكيلك",
    titleAccent: "الذكي بأسلوبك",
    lead: "أضف ملفاتك أو رابط موقعك، وتبني لك منصة وكيلك وكيلًا يجيب عملاءك بالعربية والإنجليزية من مستنداتك أنت، ويحوّل المحادثة إلى فريقك عند الحاجة.",
    sceneLabel:
      "مثال: وكيل متجر يجيب عن سؤال بالعربية وآخر بالإنجليزية من سياسة الشحن ويذكر الملف الذي استخدمه، وحوله الأدوات التي يمكن ربطه بها.",
    example: "مثال",
    chatTitle: "مساعد المتجر",
    chatStatus: "يجيب من ملفاتك",
    worksWith:
      "يرتبط بواتساب وميتا وrespond.io وChatwoot وسلة وزد وShopify وOdoo وERPNext وMicrosoft Dynamics وSalesforce وHubSpot وZoho CRM.",
    bubbles,
  },
};

/**
 * The logos that circle the conversation (owner, 2026-12-11): channels, the stores businesses here
 * sell on, and the ERPs and CRMs they run on. Connection options, never customers. `logo` is a file
 * in /logos; without one the tile shows the name's first letter.
 */
export interface OrbitLogo {
  name: string;
  logo?: string;
}

export const orbitOuter: readonly OrbitLogo[] = [
  { name: "WhatsApp", logo: "whatsapp" },
  { name: "Salla", logo: "salla" },
  { name: "HubSpot", logo: "hubspot" },
  { name: "Instagram", logo: "instagram" },
  { name: "Odoo", logo: "odoo" },
  { name: "respond.io", logo: "respond-io" },
  { name: "Salesforce", logo: "salesforce" },
  { name: "Messenger", logo: "messenger" },
  { name: "Zid" },
  { name: "Zoho CRM", logo: "zoho-crm" },
];

export const orbitInner: readonly OrbitLogo[] = [
  { name: "Chatwoot", logo: "chatwoot" },
  { name: "Meta", logo: "meta" },
  { name: "Shopify", logo: "shopify" },
  { name: "ERPNext", logo: "erpnext" },
  { name: "Microsoft Dynamics", logo: "microsoft-dynamics" },
  { name: "Google Sheets", logo: "google-sheets" },
];
