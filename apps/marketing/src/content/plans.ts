import type { Locale } from "../i18n";
import type { LivePlan } from "./live-plans";

/**
 * The words of the subscription plans (ADR-098 §3): audience, features, support and calls to action,
 * keyed by plan key. Prices and allowance numbers come from the Back Office catalogue through
 * `live-plans.ts`; nothing here types a plan price.
 * The pricing cards, the comparison table, the add-ons and the pricing FAQ all read from here.
 *
 * Honesty rules the tests enforce (plans.test.ts):
 * - a feature marked `available` names a capability in the claims registry or one the product ships
 *   today; anything not built yet is `planned` and shown with a "Planned" label, never as included;
 * - "no limit on agents" is about how many agents you can create, never about usage: turns, storage
 *   and processing always have an allowance;
 * - add-ons are bought only with the customer's approval: nothing is charged automatically.
 */

export type Text = { en: string; ar: string };
export type PlanId = "starter" | "business" | "agency";

export interface PlanFeature {
  /** A claims-registry id, for features the registry already words. */
  claim?: string;
  text: Text;
  status: "available" | "planned";
}

/**
 * One allowance row: its words here, its number from the catalogue (ADR-098 §3). `limit` names the
 * catalogue field; storage is shown in GB.
 */
export interface AllowanceSpec {
  label: Text;
  limit: keyof LivePlan["limits"];
  unit?: Text;
}

export interface CatalogPlan {
  id: PlanId;
  name: Text;
  /** Who it is for, one sentence. */
  audience: Text;
  /** The Agency plan's headline; the others have none. */
  headline?: Text;
  allowances: readonly AllowanceSpec[];
  /** Shown as "Everything in <plan>, and:" above the features. */
  inherits?: PlanId;
  features: readonly PlanFeature[];
  support: Text;
  cta: { label: Text; topic: PlanId };
  featured?: boolean;
}

const L = {
  agents: { en: "AI agents", ar: "وكيل ذكي" },
  workspaces: { en: "Workspaces", ar: "مساحات عمل" },
  clientWorkspaces: { en: "Client workspaces", ar: "مساحات عمل للعملاء" },
  members: { en: "Team members", ar: "أعضاء الفريق" },
  agencyMembers: { en: "Agency team members", ar: "أعضاء فريق الوكالة" },
  clientMembers: { en: "Members per client workspace", ar: "عضو لكل مساحة عميل" },
  turns: { en: "AI turns a month", ar: "رد ذكي شهريًا" },
  storage: { en: "Storage", ar: "مساحة تخزين" },
  domains: { en: "Custom domain", ar: "نطاق مخصص" },
  gb: { en: "GB", ar: "جيجابايت" },
} as const;

export const catalog: readonly CatalogPlan[] = [
  {
    id: "starter",
    name: { en: "Starter", ar: "البداية" },
    audience: {
      en: "For a team putting its first production agents in front of customers.",
      ar: "للفريق الذي يضع أول وكلائه في الإنتاج أمام العملاء.",
    },
    allowances: [
      { label: L.agents, limit: "agents" },
      { label: L.workspaces, limit: "workspaces" },
      { label: L.members, limit: "members" },
      { label: L.turns, limit: "turnsPerMonth" },
      { label: L.storage, limit: "storageBytes", unit: L.gb },
    ],
    features: [
      { claim: "studio", text: { en: "Visual agent builder", ar: "منشئ وكلاء مرئي" }, status: "available" },
      {
        claim: "specialists",
        text: { en: "A main agent with specialist agents", ar: "وكيل رئيسي مع وكلاء متخصصين" },
        status: "available",
      },
      {
        claim: "knowledge-bases",
        text: { en: "Knowledge bases from files and websites", ar: "قواعد معرفة من الملفات والمواقع" },
        status: "available",
      },
      {
        claim: "arabic-retrieval",
        text: { en: "Search that reads Arabic files properly", ar: "بحث يقرأ الملفات العربية بدقة" },
        status: "available",
      },
      {
        claim: "managed-models",
        text: {
          en: "Anthropic and OpenAI models included, no API keys",
          ar: "نماذج Anthropic وOpenAI مشمولة، دون مفاتيح API",
        },
        status: "available",
      },
      {
        text: { en: "Custom tools that call your APIs", ar: "أدوات مخصصة تستدعي أنظمتك" },
        status: "available",
      },
      {
        claim: "bridge-api",
        text: { en: "API and signed webhooks", ar: "واجهة API وwebhooks موقّعة" },
        status: "available",
      },
      { claim: "handoff", text: { en: "Hand-off to a person", ar: "التحويل لموظف" }, status: "available" },
      {
        claim: "test-chat",
        text: { en: "Test chat before you publish", ar: "محادثة تجريبية قبل النشر" },
        status: "available",
      },
      {
        claim: "conversation-history",
        text: { en: "Conversation history", ar: "سجل المحادثات" },
        status: "available",
      },
      { claim: "usage-metering", text: { en: "Usage dashboard", ar: "لوحة الاستخدام" }, status: "available" },
    ],
    support: { en: "Email support", ar: "دعم عبر البريد" },
    cta: { label: { en: "Book a demo", ar: "احجز عرضًا" }, topic: "starter" },
  },
  {
    id: "business",
    name: { en: "Business", ar: "الأعمال" },
    audience: {
      en: "For a company running agents across sales, support and operations, with several teams.",
      ar: "للشركة التي تشغّل وكلاء في المبيعات والدعم والعمليات عبر أكثر من فريق.",
    },
    allowances: [
      { label: L.agents, limit: "agents" },
      { label: L.workspaces, limit: "workspaces" },
      { label: L.members, limit: "members" },
      { label: L.turns, limit: "turnsPerMonth" },
      { label: L.storage, limit: "storageBytes", unit: L.gb },
    ],
    inherits: "starter",
    features: [
      {
        text: { en: "Several workspaces, one sign-in", ar: "أكثر من مساحة عمل بحساب واحد" },
        status: "available",
      },
      {
        claim: "members-roles",
        text: { en: "Team members and roles", ar: "أعضاء الفريق والصلاحيات" },
        status: "available",
      },
      { claim: "evaluations", text: { en: "Agent evaluations", ar: "تقييم الوكلاء" }, status: "available" },
      { claim: "traces", text: { en: "Step-by-step run traces", ar: "تتبّع كل خطوة في التشغيل" }, status: "available" },
      {
        claim: "versions",
        text: { en: "Versions and rollback", ar: "الإصدارات والرجوع لإصدار سابق" },
        status: "available",
      },
      { text: { en: "Agent templates", ar: "قوالب الوكلاء" }, status: "planned" },
      { text: { en: "Duplicate an agent", ar: "نسخ وكيل" }, status: "planned" },
    ],
    support: { en: "Priority support", ar: "دعم بأولوية" },
    cta: { label: { en: "Book a demo", ar: "احجز عرضًا" }, topic: "business" },
  },
  {
    id: "agency",
    name: { en: "Agency", ar: "الوكالات" },
    audience: {
      en: "For agencies and software houses that build and run AI agents for their own clients.",
      ar: "للوكالات وشركات البرمجيات التي تبني وتدير وكلاء ذكيين لعملائها.",
    },
    headline: { en: "Your brand. Your clients. Your agents.", ar: "علامتك. عملاؤك. وكلاؤك." },
    allowances: [
      { label: L.agents, limit: "agents" },
      { label: L.clientWorkspaces, limit: "clientWorkspaces" },
      { label: L.agencyMembers, limit: "members" },
      { label: L.clientMembers, limit: "membersPerClientWorkspace" },
      { label: L.turns, limit: "turnsPerMonth" },
      { label: L.storage, limit: "storageBytes", unit: L.gb },
      { label: L.domains, limit: "customDomains" },
    ],
    inherits: "business",
    features: [
      {
        text: { en: "Each client in its own isolated workspace", ar: "كل عميل في مساحة عمل معزولة" },
        status: "available",
      },
      {
        text: { en: "No commission on what you charge clients", ar: "بدون عمولة على ما تتقاضاه من عملائك" },
        status: "available",
      },
      { text: { en: "Agency dashboard for all your clients", ar: "لوحة وكالة لكل عملائك" }, status: "planned" },
      {
        text: { en: "Branded client portal: your name, logo and colours", ar: "بوابة عملاء باسمك وشعارك وألوانك" },
        status: "planned",
      },
      { text: { en: "Custom domain", ar: "نطاق مخصص" }, status: "planned" },
      {
        text: { en: "Client service plans and invoices", ar: "باقات خدمة وفواتير لعملائك" },
        status: "planned",
      },
    ],
    support: { en: "Assisted onboarding and priority technical support", ar: "مساعدة في الإعداد ودعم فني بأولوية" },
    cta: { label: { en: "Talk to us", ar: "تواصل معنا" }, topic: "agency" },
    featured: true,
  },
];

export const agencyDescription: Text = {
  en: "Build and manage AI agents for your clients, with dedicated client workspaces and one place to run them. The branded portal is on the way.",
  ar: "ابنِ وكلاء ذكيين لعملائك وأدرهم، مع مساحة عمل مستقلة لكل عميل ومكان واحد لإدارتهم جميعًا. أما بوابة العملاء بعلامتك فهي قيد التطوير.",
};

export interface AddOn {
  name: Text;
  price: number;
  per: Text;
}

/** Proposed add-on prices (owner, 2026-12-11); bought only with the customer's approval. */
export const addOns: readonly AddOn[] = [
  { name: { en: "Extra client workspace", ar: "مساحة عميل إضافية" }, price: 30, per: { en: "a month", ar: "شهريًا" } },
  { name: { en: "1,000 more AI turns", ar: "١٬٠٠٠ رد ذكي إضافي" }, price: 10, per: { en: "once", ar: "مرة واحدة" } },
  { name: { en: "10 GB more storage", ar: "١٠ جيجابايت تخزين إضافي" }, price: 20, per: { en: "a month", ar: "شهريًا" } },
  { name: { en: "Extra custom domain", ar: "نطاق مخصص إضافي" }, price: 15, per: { en: "a month", ar: "شهريًا" } },
];

export const tx = (l: Locale, t: Text) => t[l];
export const planName = (id: PlanId) => catalog.find((p) => p.id === id)?.name ?? { en: id, ar: id };

/** Words of the plan sheet that are not plan data: the Enterprise strip and the "in every plan" row. */
export const bookText = {
  howPoints: {
    en: [
      "A flat monthly price for the platform, or 5% less paid yearly.",
      "Model usage is included: every plan comes with AI turns a month on models we run for you.",
      "Test chats in the Studio never count toward your allowances.",
      "Reaching an allowance never charges you on its own; extra capacity is bought only when you approve it.",
    ],
    ar: [
      "سعر شهري ثابت للمنصة، أو أقل بنسبة 5% عند الدفع سنويًا.",
      "استخدام النماذج مشمول: كل باقة تأتي بعدد من الردود الذكية شهريًا على نماذج نشغّلها لك.",
      "لا تُحتسب محادثات التجربة في الاستوديو ضمن حدودك.",
      "لا يترتب على بلوغ الحد أي خصم تلقائي، ولا تُشترى السعة الإضافية إلا بموافقتك.",
    ],
  },
  everyPlan: { en: "In every plan", ar: "في كل الباقات" },
  enterpriseTitle: { en: "Enterprise", ar: "المؤسسات" },
  enterpriseCta: { en: "Contact sales", ar: "تواصل مع المبيعات" },
} as const;

export const sheetText = {
  enterpriseKicker: { en: "For large organisations", ar: "للمؤسسات الكبيرة" },
  enterpriseBody: {
    en: "Allowances, deployment and review sized to your organisation, quoted after we understand your traffic and systems.",
    ar: "حدود ونشر ومراجعة على مقاس مؤسستك، بعرض سعر بعد أن نفهم حجم محادثاتك وأنظمتك.",
  },
  enterprisePoints: {
    en: [
      "Allowances sized to your traffic",
      "Deployment requirements reviewed with your team",
      "Security questionnaire and invoiced billing",
      "Onboarding and support scope agreed in writing",
    ],
    ar: [
      "حدود على مقاس حجم محادثاتك",
      "متطلبات النشر تُراجع مع فريقك",
      "استبيان الأمان والدفع بالفاتورة",
      "الإعداد ونطاق الدعم باتفاق مكتوب",
    ],
  },
  /** Row groups of the comparison matrix: allowances first, then what each plan adds. */
  groups: {
    allowances: { en: "Monthly allowances", ar: "الحدود الشهرية" },
    starter: { en: "Build and run", ar: "البناء والتشغيل" },
    business: { en: "Teams and quality", ar: "الفرق والجودة" },
    agency: { en: "Agencies", ar: "الوكالات" },
  },
} as const;
