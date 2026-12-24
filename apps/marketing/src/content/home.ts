import type { Locale } from "../i18n";

/**
 * The home page body (owner, 2026-12-11): what Wakeelk does, shown with real screens of today's
 * Studio, in the order a customer meets it. No customer logos or outcome numbers: there are none
 * we may publish yet, and none are invented. Arabic is Modern Standard Arabic.
 */

type Text = { en: string; ar: string };

export interface Step {
  title: Text;
  body: Text;
  shot: "vibe-create" | "knowledge-stages" | "test-run";
}

export const steps: { title: Text; lead: Text; items: readonly Step[] } = {
  title: { en: "From one link to a working agent", ar: "من رابط واحد إلى وكيل يعمل" },
  lead: {
    en: "Three screens. No code to write and no model keys to buy.",
    ar: "ثلاث شاشات، بلا كود تكتبه وبلا مفاتيح نماذج تشتريها.",
  },
  items: [
    {
      title: { en: "Paste your website", ar: "ضع رابط موقعك" },
      body: {
        en: "Add your catalogues, price lists and policies. Say what the agent should do in one sentence, and Wakeelk drafts the rest.",
        ar: "أضف كتالوجاتك وقوائم أسعارك وسياساتك، واكتب في جملة واحدة ما تريده من الوكيل، وتتولى المنصة صياغة الباقي.",
      },
      shot: "vibe-create",
    },
    {
      title: { en: "Watch it learn", ar: "شاهده يتعلّم" },
      body: {
        en: "It reads your pages and files in front of you, with real counts. If one cannot be read, you see which one and why.",
        ar: "يقرأ صفحاتك وملفاتك أمامك، بأرقام حقيقية. وإن تعذرت قراءة ملف، عرفت أيّها ولماذا.",
      },
      shot: "knowledge-stages",
    },
    {
      title: { en: "Ask the hard questions, then publish", ar: "اختبره بأصعب الأسئلة، ثم انشره" },
      body: {
        en: "Talk to it the way your toughest customer would. Follow each step it takes, fix what you don't like, and put it live.",
        ar: "حدّثه كما يحدّثك أصعب عملائك. تابع كل خطوة يخطوها، وأصلح ما لا يعجبك، ثم أطلقه.",
      },
      shot: "test-run",
    },
  ],
};

export const agency: { title: Text; lead: Text; points: readonly Text[]; cta: Text } = {
  title: { en: "Build an AI agency on Wakeelk", ar: "ابنِ وكالة ذكاء اصطناعي على المنصة" },
  lead: {
    en: "Run every client’s agent from one account, and start the next one from the last one you built.",
    ar: "أدر وكلاء عملائك كلهم من حساب واحد، وابدأ كل وكيل جديد من آخر وكيل بنيته.",
  },
  points: [
    {
      en: "You set your fees and collect them. We take no commission.",
      ar: "تحدد أسعارك وتحصّلها بنفسك، ولا نأخذ عمولة.",
    },
    { en: "Each client has a workspace with its own data and members.", ar: "لكل عميل مساحة عمل ببياناتها وأعضائها." },
    {
      en: "Move an agent between workspaces with export and import.",
      ar: "تنقل الوكيل بين مساحات العمل بالتصدير والاستيراد.",
    },
  ],
  cta: { en: "See the Agency plan", ar: "اطّلع على باقة الوكالات" },
};

export const tx = (l: Locale, t: Text) => t[l];
