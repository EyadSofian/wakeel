/** Copy for the inner pages, in both locales. Shapes match exactly. */
import type { ByLocale } from "../i18n";

const en = {
  meta: {
    home: [
      "Wakeelk — AI agents that answer, act and sell",
      "Give Wakeelk your website and files and get an AI agent on WhatsApp, Instagram, Messenger and your site, with one inbox, deals and tasks for your team.",
    ],
    platform: [
      "Platform — Wakeelk",
      "The Studio, specialists and tools, knowledge bases, tables, the Bridge API, handoff, test and runs, evaluations and models.",
    ],
    solutions: [
      "Solutions — Wakeelk",
      "How teams use Wakeelk for support, sales, e-commerce, education, enterprise and agency work.",
    ],
    integrations: ["Integrations — Wakeelk", "Connect Wakeelk to inboxes, channels, CRMs, stores and model providers."],
    channels: [
      "Channels — Wakeelk integrations",
      "Reach customers on WhatsApp, Instagram, web chat and more through the inbox you already use.",
    ],
    models: [
      "Model providers — Wakeelk integrations",
      "Anthropic and OpenAI today; Gemini, Llama, Mistral, DeepSeek and others on request.",
    ],
    pricing: [
      "Pricing — Wakeelk",
      "Starter $200, Business $400 and Agency $600 a month, 5% less billed yearly. Models included; Enterprise by quote.",
    ],
    security: [
      "Security — Wakeelk",
      "How Wakeelk is designed to separate tenants, protect secrets and contain code, and what is not yet in place.",
    ],
    about: [
      "About — Wakeelk",
      "Wakeelk builds AI agents that answer customers, act in your systems and work beside your team.",
    ],
    contact: ["Contact — Wakeelk", "Book a demo or ask a question about Wakeelk."],
    legal: ["Legal — Wakeelk", "Terms of service, privacy, refunds, acceptable use and cookies."],
    notFound: ["Page not found — Wakeelk", "This page does not exist."],
  },
  platform: {
    kicker: "Platform",
    title: "Everything an agent needs, nothing it should not have.",
    lead: "Wakeelk has three parts that matter: a Studio where you describe and shape an agent, a runtime that answers each message and records every step, and a Bridge API that connects your channels. It is in private preview.",
    groupLead: {
      Build: "Describe the agent, then decide what it may use.",
      Know: "Give agents your documents and your structured data.",
      Connect: "Plug agents into your inbox and your systems, and hand off to people.",
      Observe: "See what happened, test before you publish, and choose models.",
    },
  },
  solutions: {
    kicker: "Solutions",
    title: "Agents for the conversations your team has every day.",
    lead: "Each use case shows an illustrative workflow, the systems it can connect to and where a person takes over.",
  },
  integrations: {
    all: [
      "Integrations",
      "Connect Wakeelk to the tools you already use.",
      "Your agent works inside the tools you have: channels, CRM, store and sheets. Each entry shows how it connects.",
    ],
    channels: [
      "Channels",
      "Reach customers on their channels, through your inbox.",
      "Your inbox or provider connects WhatsApp, Instagram, web chat and others, and sends conversations to your agent through the Bridge API.",
    ],
    models: [
      "Model providers",
      "Leading models, included in your plan.",
      "Anthropic and OpenAI are ready today. Gemini, Llama, Mistral, DeepSeek, Grok and the others are added on request. Model usage is part of your plan, with no provider account or API key to manage.",
    ],
    reviewed: (d: string) =>
      `Statuses reviewed on ${d}. Product names and logos belong to their owners; listing a product does not mean it endorses Wakeelk or that we are partners.`,
    ctaTitle: "Need a system that is not listed?",
    ctaLead: "If it has an HTTPS API, your agent can call it. Tell us what you need to connect.",
  },
  pricing: {
    kicker: "Pricing",
    title: "Pick the plan that fits how you work.",
    lead: "Starter for your first agents, Business for several teams, Agency for building agents for your clients. Models are included in all three.",
    todayTitle: "What the platform does today",
    todayBody:
      "Wakeelk is in private preview. These capabilities are built and running in the preview; what your order includes, and any limits, are confirmed in writing before you buy.",
    caption: "Platform capabilities and what each does",
    capability: "Capability",
    whatItDoes: "What it does",
    othersTitle: "Charged separately, by others",
    othersBody:
      "Model usage is in your plan. Inbox, channel and messaging fees, such as WhatsApp conversation charges, are billed by those providers under their own terms.",
    buyTitle: "How to buy",
    buyBody:
      "Choose a plan on this page and pay by card. Polar takes the payment as merchant of record. After paying, create your account and your plan starts. If you already have a workspace, its owner chooses a plan in Settings, Billing. For Enterprise or invoiced billing, write to us.",
    faqTitle: "Pricing questions",
    compareTitle: "Compare the plans",
    compareLead: "Allowances are per month. Planned features are marked and are not part of a plan until they ship.",
    feature: "Feature",
    included: "Included",
    notIncluded: "Not included",
    plannedShort: "Planned",
    addonsTitle: "Add capacity when you need it",
    addonsBody:
      "Add-ons are bought only when you approve them. Reaching an allowance never charges you on its own, and nothing you built is ever deleted to make room.",
    addon: "Add-on",
    price: "Price",
    enterpriseTitle: "Need more, or your own deployment?",
    enterpriseBody:
      "Enterprise is quoted for each organisation: capacity, deployment, integrations, security review and support agreed in writing.",
    enterpriseCta: "Contact sales",
    agencyTitle: "How the Agency plan works",
    agencyPoints: [
      "You build and run agents for your clients, each client in its own workspace with its own data.",
      "You set and collect your own fees from your clients. Wakeelk takes no commission on them.",
      "Your subscription covers the platform; it is not a licence to resell or redistribute Wakeelk itself.",
    ],
  },
  security: {
    kicker: "Security",
    title: "How Wakeelk is designed to protect your data.",
    lead: "This page describes controls that are built into the platform’s code and covered by its tests, and what is not yet in place. Wakeelk is in private preview.",
    controls: "Controls in the platform",
    extra: [
      [
        "Explicit tools.",
        "An agent can only call the tools listed on it, their inputs are checked, and a tool can wait for a person to approve it before it runs.",
      ],
      [
        "User text stays out of instructions.",
        "What users, documents and tools write is never placed in a system prompt.",
      ],
      [
        "Network egress.",
        "Requests from bot code to the internet go through an egress service that blocks private and internal addresses.",
      ],
    ],
    notYet: "What is not in place yet",
    notYetItems: [
      "No independent security audit or penetration test has been completed.",
      "We hold no security or compliance certifications.",
      "Production hardening items, including sandbox isolation for the hosted service and backups, are still open.",
      "Single sign-on and custom roles are not available.",
      "A data processing agreement, service level agreement and subprocessor list will be published only once approved.",
    ],
    yours: "Your responsibilities",
    yoursItems: [
      "Keep bridge keys, API keys and signing secrets private, and rotate them if exposed.",
      "Verify webhook signatures and timestamps before trusting a delivery.",
      "Give integrations the narrowest access they need.",
      "Review what your agents may say and do; keep a person in the loop where decisions matter.",
    ],
    report: "Report a security issue",
    reportBody:
      "Write to us with “Security report” in the subject. Please include steps to reproduce and do not access data that is not yours.",
    ctaTitle: "Reviewing Wakeelk for your organisation?",
    ctaLead: "We answer security questionnaires factually, including what is not yet in place.",
  },
  about: {
    kicker: "About",
    title: "We build agents that do the work.",
    lead: "Wakeelk (وكيلك, “your agent”) is a platform for building, running and debugging AI agents that answer customers and act in your systems, with an inbox, deals and tasks for the team beside them.",
    sections: [
      [
        "Why it exists",
        "Teams that build support, sales and education bots for the Middle East and North Africa often end up stitching together a bot builder, a hand-written bridge server, an automation tool and a helpdesk. Handoff becomes a flag in a database, Arabic search is an afterthought, and when a bot says something wrong nobody can see why. Wakeelk treats those problems as the product: a first-class API between your inbox and your agent, explicit handoff, Arabic-aware retrieval that is tested, and a full trace of every turn.",
      ],
      [
        "What we focus on",
        "The agent comes first. The inbox, the deals and the website chat exist so that people can see what the agent does, take over and hand back. Wakeelk is not a general automation tool, and it works with the helpdesk, CRM and automation you already run.",
      ],
      [
        "Where it is today",
        "Wakeelk is in private preview: the platform is built and running in a private pilot, and production hardening is in progress. Wakeelk is operated by an individual, not an incorporated company.",
      ],
    ],
    contact: "Contact",
    contactBody: "Write to us or use the contact page.",
    contactLink: "contact page",
  },
  contact: {
    kicker: "Contact",
    title: "Book a demo or ask a question.",
    lead: "Tell us what your agent needs to do, which channels and systems it must work with, and the languages your customers write in.",
    prefer: "Prefer email? Write to",
    privacy:
      "Please do not send passwords, API keys, identity documents or customer conversations. We use what you send only to reply to you.",
    topics: {
      demo: "Book a demo",
      starter: "Starter plan",
      business: "Business plan",
      agency: "Agency plan",
      enterprise: "Enterprise quote",
      integration: "An integration question",
      other: "Something else",
    },
    name: "Name",
    email: "Work email",
    company: "Company",
    optional: "(optional)",
    topic: "Topic",
    message: "Message",
    submit: "Send message",
    note: "We read every message and reply by email.",
    sending: "Sending…",
    sent: "Thank you. Your message reached us and we will reply by email.",
    errSend: (email: string) => `We could not send that just now. Try again in a minute, or write to ${email}.`,
    errRate: (email: string) => `Too many messages from this address. Please wait a few minutes, or write to ${email}.`,
    errRequired: "Enter your name, your email and a message, then try again.",
    errEmail: "Enter an email address like name@example.com.",
    labels: { name: "Name", email: "Email", company: "Company" },
  },
  legal: {
    kicker: "Legal",
    title: "Terms and policies",
    lead: "The documents that govern using Wakeelk. All are readable without signing in.",
    draft: "Draft for review.",
    draftBody:
      "This policy is not yet in effect. It will be published after review by the operator and a qualified legal reviewer. Questions:",
    effective: "In effect from",
    englishOnly: "",
  },
  notFound: {
    title: "This page does not exist.",
    lead: "Check the address, or go back to the home page.",
    home: "Go to the home page",
  },
};

export type PageCopy = typeof en;

const ar: PageCopy = {
  meta: {
    home: [
      "وكيلك — وكلاء ذكاء اصطناعي يجيبون وينفّذون ويبيعون",
      "أعطِ وكيلك موقعك وملفاتك، واحصل على وكيل ذكاء اصطناعي على واتساب وإنستجرام وماسنجر وموقعك، مع صندوق وارد وصفقات ومهام لفريقك.",
    ],
    platform: [
      "المنصة — وكيلك",
      "الاستوديو والمتخصصون والأدوات وقواعد المعرفة والجداول وBridge API والتحويل إلى موظف والاختبار والتشغيلات والتقييمات والنماذج.",
    ],
    solutions: ["الحلول — وكيلك", "كيف تستخدم الفرق وكيلك في الدعم والمبيعات والتجارة والتعليم والمؤسسات والوكالات."],
    integrations: ["التكاملات — وكيلك", "اربط وكيلك بصناديق الوارد والقنوات وأنظمة العملاء والمتاجر ومزودي النماذج."],
    channels: ["القنوات — تكاملات وكيلك", "تواصل مع عملائك على واتساب وإنستجرام ودردشة الموقع وغيرها عبر صندوقك."],
    models: [
      "مزودو النماذج — تكاملات وكيلك",
      "Anthropic وOpenAI اليوم، وGemini وLlama وMistral وDeepSeek وغيرها عند الطلب.",
    ],
    pricing: [
      "الأسعار — وكيلك",
      "البداية 200 دولار، الأعمال 400 دولار، الوكالات 600 دولار شهريًا، وأقل 5% سنويًا. النماذج مشمولة؛ والمؤسسات بعرض سعر.",
    ],
    security: ["الأمان — وكيلك", "كيف صُمم وكيلك لعزل البيانات وحماية الأسرار واحتواء الكود، وما لم يكتمل بعد."],
    about: ["من نحن — وكيلك", "نبني وكلاء ذكاء اصطناعي يردون على العملاء وينفّذون داخل أنظمتك ويعملون مع فريقك."],
    contact: ["تواصل معنا — وكيلك", "احجز عرضًا أو اسأل سؤالًا عن وكيلك."],
    legal: ["القانونية — وكيلك", "شروط الخدمة والخصوصية والاسترداد والاستخدام المقبول وملفات تعريف الارتباط."],
    notFound: ["الصفحة غير موجودة — وكيلك", "هذه الصفحة غير موجودة."],
  },
  platform: {
    kicker: "المنصة",
    title: "كل ما يحتاجه الوكيل، ولا شيء لا يجب أن يملكه.",
    lead: "لوكيلك ثلاثة أجزاء مهمة: استوديو تصف فيه الوكيل وتشكّله، ومحرك تشغيل يجيب عن كل رسالة ويسجّل كل خطوة، وBridge API تربط قنواتك. المنصة في مرحلة معاينة خاصة.",
    groupLead: {
      Build: "صِف الوكيل، ثم حدّد ما يُسمح له باستخدامه.",
      Know: "أعطِ الوكيل مستنداتك وبياناتك المنظمة.",
      Connect: "اربط الوكيل بصندوقك وأنظمتك، وحوّل المحادثة إلى موظفيك.",
      Observe: "اعرف ما حدث، واختبر قبل النشر، واختر النماذج.",
    },
  },
  solutions: {
    kicker: "الحلول",
    title: "وكلاء للمحادثات التي يخوضها فريقك كل يوم.",
    lead: "كل حالة استخدام تعرض مسارًا توضيحيًا، والأنظمة التي تتصل بها، ومتى يتولى موظف.",
  },
  integrations: {
    all: [
      "التكاملات",
      "اربط وكيلك بالأدوات التي تستخدمها.",
      "يعمل وكيلك داخل أدواتك: القنوات ونظام العملاء والمتجر والجداول. وكل بطاقة توضح طريقة الربط.",
    ],
    channels: [
      "القنوات",
      "تواصل مع عملائك على قنواتهم، عبر صندوقك.",
      "صندوقك أو مزودك يربط واتساب وإنستجرام ودردشة الموقع وغيرها، ويرسل المحادثات لوكيلك عبر Bridge API.",
    ],
    models: [
      "مزودو النماذج",
      "أبرز النماذج، مشمولة في باقتك.",
      "Anthropic وOpenAI جاهزة اليوم، وGemini وLlama وMistral وDeepSeek وGrok وغيرها تُضاف عند الطلب. استخدام النماذج جزء من باقتك، دون حساب لدى مزود أو مفتاح API تديره.",
    ],
    reviewed: (d: string) =>
      `رُوجعت الحالات في ${d}. أسماء المنتجات وشعاراتها ملك لأصحابها، وذكرها لا يعني تأييدًا أو شراكة.`,
    ctaTitle: "تحتاج نظامًا غير موجود؟",
    ctaLead: "إن كان له HTTPS API فوكيلك يستطيع استدعاءه. أخبرنا بما تريد ربطه.",
  },
  pricing: {
    kicker: "الأسعار",
    title: "اختر الباقة التي تناسب طريقة عملك.",
    lead: "باقة البداية لأول وكلائك، وباقة الأعمال لأكثر من فريق، وباقة الوكالات لبناء وكلاء لعملائك. والنماذج مشمولة في الباقات الثلاث.",
    todayTitle: "ما تقدمه المنصة اليوم",
    todayBody:
      "وكيلك في مرحلة معاينة خاصة. هذه الإمكانات مبنية وتعمل في المعاينة، وما يتضمنه طلبك وأي حدود يُؤكَّد كتابيًا قبل الشراء.",
    caption: "إمكانات المنصة وما تفعله كل منها",
    capability: "الإمكانية",
    whatItDoes: "ماذا تفعل",
    othersTitle: "تكاليف يحاسبك عليها آخرون",
    othersBody:
      "استخدام النماذج داخل باقتك. أما رسوم الصناديق والقنوات والرسائل مثل محادثات واتساب فيحاسبك عليها مزودوها وفق شروطهم.",
    buyTitle: "طريقة الشراء",
    buyBody:
      "اختر باقة من هذه الصفحة وادفع بالبطاقة، وتتولى Polar تحصيل الدفعة بصفتها التاجر المسجّل. وبعد الدفع أنشئ حسابك فتبدأ باقتك. وإن كانت لديك مساحة عمل فيختار مالكها الباقة من الإعدادات ثم الفوترة. وللباقة المؤسسية أو الدفع بفاتورة راسلنا.",
    faqTitle: "أسئلة عن الأسعار",
    compareTitle: "قارن بين الباقات",
    compareLead: "الحدود شهرية. الميزات الموسومة بـ«قريبًا» ليست جزءًا من الباقة حتى إطلاقها.",
    feature: "الميزة",
    included: "مشمولة",
    notIncluded: "غير مشمولة",
    plannedShort: "قريبًا",
    addonsTitle: "أضف سعة عند الحاجة",
    addonsBody:
      "لا تُشترى الإضافات إلا بموافقتك. ولا يترتب على بلوغ الحد أي خصم تلقائي، ولا يُحذف شيء مما بنيته لتوفير مساحة.",
    addon: "الإضافة",
    price: "السعر",
    enterpriseTitle: "تحتاج إلى سعة أكبر أو نسخة خاصة؟",
    enterpriseBody: "باقة المؤسسات تُسعَّر لكل جهة: السعة والنشر والتكاملات ومراجعة الأمان والدعم، باتفاق مكتوب.",
    enterpriseCta: "تواصل مع المبيعات",
    agencyTitle: "كيف تعمل باقة الوكالات",
    agencyPoints: [
      "تبني وكلاء لعملائك وتديرهم، ولكل عميل مساحة عمل مستقلة ببياناته.",
      "تحدد أسعارك وتحصّلها من عملائك بنفسك، ولا تأخذ وكيلك أي عمولة عليها.",
      "اشتراكك يغطي استخدام المنصة، وليس ترخيصًا لإعادة بيع وكيلك أو توزيعها.",
    ],
  },
  security: {
    kicker: "الأمان",
    title: "كيف صُمم وكيلك لحماية بياناتك.",
    lead: "هذه الصفحة تصف الضوابط المبنية في كود المنصة والمغطاة باختباراتها، وما لم يكتمل بعد. وكيلك في مرحلة معاينة خاصة.",
    controls: "الضوابط في المنصة",
    extra: [
      [
        "أدوات صريحة.",
        "الوكيل لا يستدعي إلا الأدوات المدرجة عليه، ومدخلاتها مفحوصة، ويمكن أن تنتظر الأداة موافقة شخص قبل تشغيلها.",
      ],
      ["نص المستخدم خارج التعليمات.", "ما يكتبه المستخدمون والمستندات والأدوات لا يوضع أبدًا في تعليمات النظام."],
      ["الخروج للشبكة.", "طلبات كود الوكيل للإنترنت تمر عبر خدمة خروج تحجب العناوين الخاصة والداخلية."],
    ],
    notYet: "ما لم يكتمل بعد",
    notYetItems: [
      "لم يُستكمل أي تدقيق أمني مستقل أو اختبار اختراق.",
      "لا نحمل شهادات أمنية أو شهادات امتثال.",
      "بنود تقوية الإنتاج، ومنها عزل البيئة المعزولة في الخدمة المستضافة والنسخ الاحتياطي، ما زالت مفتوحة.",
      "تسجيل الدخول الموحد والأدوار المخصصة غير متاحين.",
      "اتفاقية معالجة البيانات واتفاقية مستوى الخدمة وقائمة المعالجين الفرعيين تُنشر بعد اعتمادها فقط.",
    ],
    yours: "مسؤولياتك",
    yoursItems: [
      "احفظ مفاتيح Bridge ومفاتيح API وأسرار التوقيع، ودوّرها إن انكشفت.",
      "تحقق من توقيع الـ webhook وطابعه الزمني قبل الوثوق بالإرسال.",
      "أعطِ التكاملات أقل صلاحية تحتاجها.",
      "راجع ما يقوله وكلاؤك ويفعلونه، وأبقِ شخصًا في الحلقة حيث تهم القرارات.",
    ],
    report: "الإبلاغ عن مشكلة أمنية",
    reportBody: "راسلنا وضع «Security report» في العنوان، مع خطوات إعادة المشكلة، ولا تصل إلى بيانات ليست لك.",
    ctaTitle: "تراجع وكيلك لمؤسستك؟",
    ctaLead: "نجيب استبيانات الأمن بدقة، بما فيها ما لم يكتمل بعد.",
  },
  about: {
    kicker: "من نحن",
    title: "نبني وكلاء يُنجزون العمل.",
    lead: "وكيلك (Wakeelk) منصة لبناء وكلاء ذكاء اصطناعي يردون على العملاء وينفّذون داخل أنظمتك، ومعهم صندوق وارد وصفقات ومهام لفريقك.",
    sections: [
      [
        "لماذا وُجد",
        "الفرق التي تبني وكلاء دعم ومبيعات وتعليم في الشرق الأوسط وشمال أفريقيا تنتهي غالبًا بتجميع أداة بناء وخادم ربط يدوي وأداة أتمتة ونظام دعم. التسليم يصبح علامة في قاعدة بيانات، والبحث بالعربية فكرة لاحقة، وحين يخطئ الوكيل لا يعرف أحد السبب. وكيلك يجعل هذه المشاكل هي المنتج: واجهة أساسية بين صندوقك ووكيلك، وتسليم صريح، واسترجاع عربي مختبر، وتتبّع كامل لكل جولة.",
      ],
      [
        "على ماذا نركّز",
        "الوكيل أولًا. أما صندوق الوارد والصفقات ودردشة الموقع فلكي يرى فريقك ما يفعله الوكيل، ويستلم منه، ويعيد إليه. وكيلك ليس أداة أتمتة عامة، ويعمل مع نظام الدعم ونظام العملاء والأتمتة التي لديك.",
      ],
      [
        "أين هو اليوم",
        "وكيلك في مرحلة معاينة خاصة: المنصة مبنية وتعمل في تجربة خاصة، وتقوية الإنتاج جارية. يشغّل وكيلك فرد وليس شركة مسجلة.",
      ],
    ],
    contact: "تواصل",
    contactBody: "راسلنا أو استخدم صفحة التواصل.",
    contactLink: "صفحة التواصل",
  },
  contact: {
    kicker: "تواصل معنا",
    title: "احجز عرضًا أو اسأل سؤالًا.",
    lead: "أخبرنا بما يجب أن يفعله وكيلك، والقنوات والأنظمة التي يعمل معها، واللغات التي يكتب بها عملاؤك.",
    prefer: "تفضّل البريد؟ راسلنا على",
    privacy: "من فضلك لا ترسل كلمات مرور أو مفاتيح API أو وثائق هوية أو محادثات عملاء. نستخدم ما ترسله فقط للرد عليك.",
    topics: {
      demo: "حجز عرض",
      starter: "باقة البداية",
      business: "باقة الأعمال",
      agency: "باقة الوكالات",
      enterprise: "عرض سعر للمؤسسات",
      integration: "سؤال عن تكامل",
      other: "موضوع آخر",
    },
    name: "الاسم",
    email: "بريد العمل",
    company: "الشركة",
    optional: "(اختياري)",
    topic: "الموضوع",
    message: "الرسالة",
    submit: "أرسل الرسالة",
    note: "نقرأ كل رسالة ونرد عليها بالبريد.",
    sending: "جارٍ الإرسال…",
    sent: "شكرًا لك. وصلتنا رسالتك وسنرد عليك بالبريد.",
    errSend: (email: string) => `تعذّر إرسال الرسالة الآن. حاول بعد دقيقة، أو راسلنا على ${email}.`,
    errRate: (email: string) => `أرسلتَ رسائل كثيرة. انتظر بضع دقائق، أو راسلنا على ${email}.`,
    errRequired: "اكتب اسمك وبريدك ورسالتك ثم حاول مرة أخرى.",
    errEmail: "اكتب بريدًا مثل name@example.com.",
    labels: { name: "الاسم", email: "البريد", company: "الشركة" },
  },
  legal: {
    kicker: "القانونية",
    title: "الشروط والسياسات",
    lead: "المستندات التي تحكم استخدام وكيلك، وكلها متاحة دون تسجيل دخول.",
    draft: "مسودة للمراجعة.",
    draftBody: "هذه السياسة غير سارية بعد، وتُنشر بعد مراجعة المشغّل ومراجع قانوني مؤهل. للاستفسار:",
    effective: "سارية من",
    englishOnly: "النص القانوني متاح حاليًا بالإنجليزية.",
  },
  notFound: {
    title: "هذه الصفحة غير موجودة.",
    lead: "تأكد من العنوان أو عد إلى الصفحة الرئيسية.",
    home: "الصفحة الرئيسية",
  },
};

export const pages: ByLocale<PageCopy> = { en, ar };
