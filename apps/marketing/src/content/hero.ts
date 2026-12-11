import type { Locale } from "../i18n";

/**
 * The home hero (owner, 2026-12-11): the slogan, what Wakeelk does in one sentence, and a product
 * scene. The scene is an example, labelled as one, with a fictional store; every line in it is
 * something the product does today: answering in Egyptian Arabic and in English from the store's own
 * files, citing the file, calling tools and handing off to a person.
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
  /** The H1 in three parts: before the language switch, the switch, after it (accented). */
  titleBefore: string;
  titleAccent: string;
  titleAfter?: string;
  lead: string;
  sceneLabel: string;
  example: string;
  chatTitle: string;
  /** The Studio tabs on the window's bar; the second is shown as open. */
  tabs: readonly string[];
  composer: string;
  worksWith: string;
  bubbles: readonly HeroBubble[];
  knowledge: { title: string; rows: readonly { name: string; state: string; working?: boolean }[] };
  tools: { title: string; rows: readonly { name: string; via: string; logo: string; approval?: string }[] };
}

/** Same conversation on both locales: it is the proof that one agent answers in both languages. */
const bubbles: readonly HeroBubble[] = [
  {
    from: "customer",
    text: "عندكم الكوتشي الأبيض مقاس ٤٢؟ والشحن للمعادي بكام؟",
    dir: "rtl",
  },
  {
    from: "agent",
    text: "أيوه، مقاس ٤٢ متاح. الشحن للمعادي ٥٠ جنيه ويوصلك خلال يومين. أبعتلك لينك الطلب؟",
    source: "سياسة-الشحن.pdf · ص ٢",
    dir: "rtl",
  },
  { from: "customer", text: "Do you ship to Riyadh too?", dir: "ltr" },
  {
    from: "agent",
    text: "Yes. Riyadh takes 4–6 working days and costs 35 SAR. Want me to add it to your order?",
    source: "shipping-policy.pdf · p. 3",
    dir: "ltr",
  },
];

export const hero: Record<Locale, HeroContent> = {
  en: {
    badge: "Customer agents for businesses that sell in Arabic and English",
    badgeTag: "Preview",
    titleBefore: "Vibe your",
    titleAccent: "AI agent",
    lead: "Add your files or your website. Wakeelk builds an agent that answers your customers in Arabic and English from your own documents, and hands the chat to your team when it should.",
    sceneLabel:
      "Example: a store's agent answers an Egyptian Arabic question and an English one from its shipping policy, with the file it used.",
    example: "Example",
    chatTitle: "Store assistant",
    tabs: ["Build", "Test", "Runs"],
    composer: "Message your agent…",
    worksWith: "Works with",
    bubbles,
    knowledge: {
      title: "Knowledge",
      rows: [
        { name: "كتالوج المنتجات.pdf", state: "Ready" },
        { name: "shipping-policy.docx", state: "Ready" },
        { name: "yourstore.com", state: "Reading pages", working: true },
      ],
    },
    tools: {
      title: "Tools",
      rows: [
        { name: "Check order status", via: "Odoo", logo: "odoo" },
        { name: "Hand off to a person", via: "Chatwoot", logo: "chatwoot" },
        { name: "Send a WhatsApp template", via: "WhatsApp", logo: "whatsapp", approval: "Asks first" },
      ],
    },
  },
  ar: {
    badge: "وكلاء خدمة عملاء للشركات اللي بتبيع بالعربي والإنجليزي",
    badgeTag: "معاينة",
    titleBefore: "صمّم",
    titleAccent: "وكيلك الذكي",
    titleAfter: "على مزاجك",
    lead: "ارفع ملفاتك أو رابط موقعك، ووكيلك تبني لك وكيلًا يرد على عملائك بالعربي والإنجليزي من مستنداتك أنت، ويحوّل المحادثة لفريقك وقت اللزوم.",
    sceneLabel: "مثال: وكيل متجر يرد على سؤال بالمصري وسؤال بالإنجليزي من سياسة الشحن، ويذكر الملف الذي استخدمه.",
    example: "مثال",
    chatTitle: "مساعد المتجر",
    tabs: ["البناء", "التجربة", "التشغيلات"],
    composer: "اكتب رسالة لوكيلك…",
    worksWith: "يعمل مع",
    bubbles,
    knowledge: {
      title: "المعرفة",
      rows: [
        { name: "كتالوج المنتجات.pdf", state: "جاهز" },
        { name: "shipping-policy.docx", state: "جاهز" },
        { name: "yourstore.com", state: "يقرأ الصفحات", working: true },
      ],
    },
    tools: {
      title: "الأدوات",
      rows: [
        { name: "متابعة حالة الطلب", via: "Odoo", logo: "odoo" },
        { name: "التحويل لموظف", via: "Chatwoot", logo: "chatwoot" },
        { name: "إرسال قالب واتساب", via: "WhatsApp", logo: "whatsapp", approval: "يستأذن أولًا" },
      ],
    },
  },
};

/**
 * The "Works with" row under the calls to action (owner, 2026-12-11): channels, the stores
 * businesses here sell on, and the ERPs and CRMs businesses here run on. Connection options, never customers. `logo`
 * is a file in /logos; without one the chip shows the name's first letter.
 */
export const heroWorksWith: readonly { name: string; logo?: string }[] = [
  { name: "WhatsApp", logo: "whatsapp" },
  { name: "Meta", logo: "meta" },
  { name: "respond.io", logo: "respond-io" },
  { name: "Chatwoot", logo: "chatwoot" },
  { name: "Salla", logo: "salla" },
  { name: "Zid" },
  { name: "Shopify", logo: "shopify" },
  { name: "Odoo", logo: "odoo" },
  { name: "ERPNext", logo: "erpnext" },
  { name: "Microsoft Dynamics", logo: "microsoft-dynamics" },
  { name: "Salesforce", logo: "salesforce" },
  { name: "HubSpot", logo: "hubspot" },
  { name: "Zoho CRM", logo: "zoho-crm" },
];
