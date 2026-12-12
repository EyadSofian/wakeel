import type { Locale } from "../i18n";

/**
 * The home page body (owner, 2026-12-11): what Wakeelk does, shown with real screens of today's
 * Studio, in the order a customer meets it. No customer logos or outcome numbers: there are none
 * we may publish yet, and none are invented. Arabic is Modern Standard Arabic.
 */

type Text = { en: string; ar: string };

export interface Step {
  n: string;
  title: Text;
  body: Text;
  shot: "vibe-create" | "knowledge-stages" | "test-run";
}

export const steps: { kicker: Text; title: Text; lead: Text; items: readonly Step[] } = {
  kicker: { en: "How it works", ar: "كيف يعمل" },
  title: { en: "From your files to a live agent", ar: "من ملفاتك إلى وكيل يعمل" },
  lead: {
    en: "Three steps, each one a real screen of the Studio.",
    ar: "ثلاث خطوات، كل منها شاشة حقيقية من الاستوديو.",
  },
  items: [
    {
      n: "01",
      title: { en: "Add what you know", ar: "أضف ما تعرفه" },
      body: {
        en: "Your website, catalogues, price lists and policies, in Arabic or English. Describe the agent in a sentence, or leave it to Wakeelk.",
        ar: "موقعك وكتالوجاتك وقوائم أسعارك وسياساتك، بالعربية أو بالإنجليزية. صِف الوكيل في جملة، أو اترك ذلك لوكيلك.",
      },
      shot: "vibe-create",
    },
    {
      n: "02",
      title: { en: "Watch it read", ar: "تابعه وهو يقرأ" },
      body: {
        en: "Every page and file goes through fetching, parsing, chunking, embedding and indexing, with real counts and the reason when a file cannot be read.",
        ar: "تمر كل صفحة وكل ملف بالجلب والتحليل والتقسيم والتضمين والفهرسة، بأرقام حقيقية، مع ذكر السبب إن تعذرت قراءة ملف.",
      },
      shot: "knowledge-stages",
    },
    {
      n: "03",
      title: { en: "Test it, then publish", ar: "جرّبه ثم انشره" },
      body: {
        en: "Talk to the draft and see every step it took: what it searched, which tools it called and how long each took. Publish when it answers right.",
        ar: "تحدّث إلى المسودة وشاهد كل خطوة قام بها: ما بحث عنه، والأدوات التي استدعاها، والوقت الذي استغرقته كل خطوة. انشره حين تصبح إجاباته صحيحة.",
      },
      shot: "test-run",
    },
  ],
};

export interface Card {
  title: Text;
  body: Text;
}

export const handoff: { kicker: Text; title: Text; lead: Text; cards: readonly Card[] } = {
  kicker: { en: "Your team stays in charge", ar: "فريقك هو صاحب القرار" },
  title: {
    en: "The agent answers. Your team takes over when it should.",
    ar: "الوكيل يجيب، وفريقك يتولى المحادثة حين يلزم.",
  },
  lead: {
    en: "You set what the agent may do on its own, what needs a person's approval, and when the chat goes to your team.",
    ar: "أنت تحدد ما يفعله الوكيل وحده، وما يحتاج إلى موافقة شخص، ومتى تنتقل المحادثة إلى فريقك.",
  },
  cards: [
    {
      title: { en: "Built from a description", ar: "يُبنى من وصف" },
      body: {
        en: "Wakeelk writes the instructions, the specialists and the tools from what it learned about your business. You change any part on the graph.",
        ar: "تكتب وكيلك التعليمات والمتخصصين والأدوات مما تعلمته عن نشاطك، وتعدّل أي جزء منها على المخطط.",
      },
    },
    {
      title: { en: "Approval before it acts", ar: "موافقة قبل التنفيذ" },
      body: {
        en: "Mark a tool, such as creating an order or sending a WhatsApp template, as needing approval. The agent waits for a person before it runs.",
        ar: "حدد أن أداة ما، مثل إنشاء طلب أو إرسال قالب واتساب، تحتاج إلى موافقة، فينتظر الوكيل موافقة شخص قبل تنفيذها.",
      },
    },
    {
      title: { en: "Hand-off with the whole story", ar: "تحويل مع القصة كاملة" },
      body: {
        en: "When a customer asks for a person, the chat moves to your inbox, such as Chatwoot, with the conversation so far. Nobody repeats themselves.",
        ar: "حين يطلب العميل موظفًا، تنتقل المحادثة إلى صندوق الوارد لديك، مثل Chatwoot، ومعها ما دار حتى الآن، فلا يكرر أحد كلامه.",
      },
    },
  ],
};

export const arabic: { kicker: Text; title: Text; lead: Text; points: readonly Text[] } = {
  kicker: { en: "Arabic and English", ar: "العربية والإنجليزية" },
  title: {
    en: "Built for businesses that work in Arabic",
    ar: "مصمّم للشركات التي تعمل بالعربية",
  },
  lead: {
    en: "One agent reads your Arabic and English files and answers each customer in the language they write in.",
    ar: "وكيل واحد يقرأ ملفاتك العربية والإنجليزية، ويجيب كل عميل باللغة التي يكتب بها.",
  },
  points: [
    {
      en: "Reads Arabic PDFs, Word and Excel files, and Arabic web pages.",
      ar: "يقرأ ملفات PDF وWord وExcel العربية وصفحات الويب العربية.",
    },
    {
      en: "Search that understands Arabic spelling variants and mixed Arabic and English questions.",
      ar: "بحث يفهم اختلافات الكتابة العربية والأسئلة التي تمزج العربية بالإنجليزية.",
    },
    {
      en: "Every answer names the file it came from, so you can check it.",
      ar: "كل إجابة تذكر الملف الذي جاءت منه، لتتمكن من التحقق منها.",
    },
  ],
};

export const control: { kicker: Text; title: Text; lead: Text; cards: readonly (Card & { claim: string })[] } = {
  kicker: { en: "Control and security", ar: "التحكم والأمان" },
  title: { en: "Your data stays yours", ar: "بياناتك تبقى ملكك" },
  lead: {
    en: "Designed so each business's data stays its own, and checked by tests that run on every change.",
    ar: "مصمّم لتبقى بيانات كل نشاط خاصة به، وتتحقق من ذلك اختبارات تعمل مع كل تغيير.",
  },
  cards: [
    {
      claim: "tenant-isolation",
      title: { en: "Each workspace sealed off", ar: "كل مساحة عمل معزولة" },
      body: {
        en: "Every query runs inside one workspace at the database level. One agent cannot read another's knowledge.",
        ar: "يعمل كل استعلام داخل مساحة عمل واحدة على مستوى قاعدة البيانات، فلا يستطيع وكيل قراءة معرفة وكيل آخر.",
      },
    },
    {
      claim: "managed-models",
      title: { en: "Models without the key management", ar: "نماذج دون إدارة مفاتيح" },
      body: {
        en: "Choose Anthropic or OpenAI models per agent. We hold the provider accounts, so no API key ever sits in your workspace.",
        ar: "اختر نماذج Anthropic أو OpenAI لكل وكيل. نحن نتولى حسابات المزودين، فلا يُحفظ أي مفتاح API في مساحة عملك.",
      },
    },
    {
      claim: "sandboxed-code",
      title: { en: "Code in a sandbox", ar: "الكود في بيئة معزولة" },
      body: {
        en: "Custom code runs apart from the platform, and outbound requests pass a service that blocks private addresses.",
        ar: "يعمل الكود المخصص بمعزل عن المنصة، وتمر الطلبات الخارجية عبر خدمة تحجب العناوين الخاصة.",
      },
    },
    {
      claim: "trace-redaction",
      title: { en: "Secrets kept out of logs", ar: "الأسرار خارج السجلات" },
      body: {
        en: "Keys, tokens and passwords are masked before anything is recorded, in traces and in error details.",
        ar: "تُخفى المفاتيح والرموز وكلمات المرور قبل تسجيل أي شيء، في التتبّع وفي تفاصيل الأخطاء.",
      },
    },
  ],
};

export const agency: { kicker: Text; title: Text; lead: Text; points: readonly Text[]; cta: Text } = {
  kicker: { en: "For agencies", ar: "للوكالات" },
  title: { en: "Your brand. Your clients. Your agents.", ar: "علامتك. عملاؤك. وكلاؤك." },
  lead: {
    en: "Build and run AI agents for your clients from one place, each client in its own workspace.",
    ar: "ابنِ وكلاء ذكيين لعملائك وأدرهم من مكان واحد، ولكل عميل مساحة عمل مستقلة.",
  },
  points: [
    { en: "Set and collect your own fees. No commission.", ar: "حدّد أسعارك وحصّلها بنفسك، دون عمولة." },
    { en: "Client workspaces with their own data and members.", ar: "مساحات عمل للعملاء ببياناتها وأعضائها." },
    {
      en: "A branded client portal and custom domain are on the way.",
      ar: "بوابة العملاء بعلامتك والنطاق المخصص في الطريق.",
    },
  ],
  cta: { en: "See the Agency plan", ar: "اطّلع على باقة الوكالات" },
};

export const tx = (l: Locale, t: Text) => t[l];
