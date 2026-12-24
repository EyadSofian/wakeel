import type { Locale } from "../i18n";

/**
 * The home page's scenes below the hero (owner, 2026-12-24): the tangle, the suite (inbox, deals,
 * web chat), the capability cards, the engine grid and the closing panel. Wording stays inside
 * claims.ts. Names and conversations are examples of a fictional store. Each edition uses its own
 * language only.
 */

export type SceneChannel = "whatsapp" | "instagram" | "messenger" | "web";

export type SuiteId = "inbox" | "deals" | "webchat";
export type CapabilityId = "architect" | "files" | "tools" | "handoff" | "followup" | "runs" | "versions";
export type EngineId = "sources" | "approval" | "isolation" | "models" | "sandbox" | "redaction";

export interface HomeScenesCopy {
  tangle: {
    title: string;
    lead: string;
    /** One knot each: the channels, the systems, the customer's questions. */
    knots: readonly [
      { title: string; body: string; channels: readonly SceneChannel[] },
      { title: string; body: string; systems: readonly string[] },
      { title: string; body: string; questions: readonly string[] },
    ];
  };
  suite: {
    title: string;
    lead: string;
    panels: readonly { id: SuiteId; title: string; body: string; points: readonly string[]; alt: string }[];
    sample: string;
  };
  capabilities: {
    title: string;
    lead: string;
    previous: string;
    next: string;
    list: string;
    cards: readonly { id: CapabilityId; title: string; body: string; href: string }[];
    demo: {
      files: readonly { name: string; state: string }[];
      team: { lead: string; members: readonly string[] };
      tools: readonly string[];
      runs: readonly { name: string; time: string; share: number }[];
      handoff: { reason: string; summary: string; to: string };
      followup: { quiet: string; wait: string; message: string };
      versions: readonly { name: string; state: string; live?: boolean }[];
    };
  };
  engine: {
    title: string;
    lead: string;
    cells: readonly { id: EngineId; title: string; body: string }[];
    demo: {
      answer: string;
      source: string;
      approve: string;
      reject: string;
      approved: string;
      act: string;
      workspaces: readonly string[];
      models: readonly string[];
      blocked: string;
      allowed: string;
      secret: string;
    };
    link: string;
  };
  solutions: { title: string; example: string; kinds: Record<"input" | "action" | "handoff", string> };
  closing: {
    title: string;
    lead: string;
    demo: { url: string; build: string; hello: string; ask: string; answer: string };
  };
}

export const homeScenes: Record<Locale, HomeScenesCopy> = {
  en: {
    tangle: {
      title: "An unanswered message is a lost sale",
      lead: "Customers write at midnight, on weekends and in your busiest hour. Your team is stuck in this knot.",
      knots: [
        {
          title: "Every channel is its own queue",
          body: "WhatsApp, Instagram, Messenger and your website fill up separately. Nobody sees the whole customer.",
          channels: ["whatsapp", "instagram", "messenger", "web"],
        },
        {
          title: "The answer is somewhere else",
          body: "The price is in a sheet, the stock is in your ERP and the policy is in a file. The customer waits while someone looks.",
          systems: ["odoo", "google-sheets", "shopify", "google-drive"],
        },
        {
          title: "The customer will not wait",
          body: "They ask once, then they ask your competitor. The sale goes to whoever answers first.",
          questions: ["Where is my order?", "Do you have it in 42?", "Hello?"],
        },
      ],
    },
    suite: {
      title: "See every chat. Step in when it matters.",
      lead: "The conversation, the customer and the deal sit side by side, so nothing falls between three tools.",
      panels: [
        {
          id: "inbox",
          title: "One inbox for your agent and your team",
          body: "WhatsApp, Instagram, Messenger and website chat arrive in one list. See what the agent is handling, take over with a reply, and hand the chat back when you are done.",
          points: [
            "Assign, snooze and resolve",
            "Private notes for your team",
            "Failed messages you can see and resend",
          ],
          alt: "The Wakeelk inbox: a list of customer chats, an open conversation the agent handed to a person, and the customer's details.",
        },
        {
          id: "deals",
          title: "The chat turns into a deal",
          body: "The agent opens the deal, moves it through your stages, writes the next step and creates the task. Your sales team starts the day knowing who to call.",
          points: ["Pipelines with your own stages", "Stages that ask for what is missing", "Tasks with reminders"],
          alt: "The Wakeelk deals board: open deals in five stages, with their value and next step.",
        },
        {
          id: "webchat",
          title: "A website chat that starts the conversation",
          body: "Popups change with the page: sizing help on a product, a code at checkout. AI drafts them from your site, in your colours. One line of code puts the chat live.",
          points: ["Popups for each page", "Your logo and colours", "A shareable page of its own"],
          alt: "The web chat settings: the chat's name and greeting, beside a live preview of a popup on a website.",
        },
      ],
      sample: "Real Wakeelk screens with sample data.",
    },
    capabilities: {
      title: "An AI agent built to finish the job",
      lead: "Seven things that separate an agent from a chatbot.",
      previous: "Previous cards",
      next: "Next cards",
      list: "What a Wakeelk agent can do",
      cards: [
        {
          id: "architect",
          title: "Describe it and watch it take shape",
          body: "The Architect writes the instructions, the specialists and the tools. Ask for a change and it redraws the agent.",
          href: "/platform/studio/",
        },
        {
          id: "files",
          title: "It knows your business by heart",
          body: "It reads your website, PDFs, Word and Excel, in Arabic and English, and searches them for each answer.",
          href: "/platform/knowledge-bases/",
        },
        {
          id: "tools",
          title: "It works inside your systems",
          body: "Ready cards for Odoo, Zoho CRM, Google Sheets, email and calendar. Anything else connects by API or MCP.",
          href: "/integrations/",
        },
        {
          id: "handoff",
          title: "The story travels with the chat",
          body: "When a person is needed, your team gets the reason, a summary and an email alert.",
          href: "/platform/human-handoff/",
        },
        {
          id: "followup",
          title: "It follows up when they go quiet",
          body: "Choose how long to wait. The agent sends one message, then passes the chat to your team.",
          href: "/solutions/sales/",
        },
        {
          id: "runs",
          title: "You can see why it said that",
          body: "Every search, model call and tool, with its time and tokens. When an answer is wrong, you find the step.",
          href: "/platform/test-and-runs/",
        },
        {
          id: "versions",
          title: "Publish a change. Take it back.",
          body: "Edit a draft while the live agent keeps working. Publish when it is right, and roll back if it isn't.",
          href: "/platform/studio/",
        },
      ],
      demo: {
        files: [
          { name: "returns-policy.pdf", state: "Ready" },
          { name: "price-list.xlsx", state: "Ready" },
          { name: "oasis-store.example", state: "Reading" },
        ],
        team: { lead: "Oasis agent", members: ["Orders", "Returns", "Sales"] },
        tools: ["Find in Odoo", "Add a row to a sheet", "Send a calendar invite"],
        runs: [
          { name: "Search your files", time: "0.4 s", share: 0.22 },
          { name: "Look up the order", time: "0.6 s", share: 0.34 },
          { name: "Write the reply", time: "1.3 s", share: 0.78 },
        ],
        handoff: {
          reason: "Customer asked for a person",
          summary: "Lamp arrived broken. Order 4790. Wants a refund.",
          to: "Mona, support",
        },
        followup: {
          quiet: "No reply from the customer",
          wait: "30 min",
          message: "Still thinking about the blue one? I can keep it aside for you.",
        },
        versions: [
          { name: "Draft", state: "Testing" },
          { name: "Version 12", state: "Live", live: true },
          { name: "Version 11", state: "Roll back" },
        ],
      },
    },
    engine: {
      title: "Power to act, on your terms",
      lead: "An agent that touches orders and money has to answer to rules. These ones are built into the platform.",
      cells: [
        {
          id: "sources",
          title: "It shows its source",
          body: "Answers from your files name the file, so anyone on your team can check them.",
        },
        {
          id: "approval",
          title: "It asks before it acts",
          body: "The customer confirms, or someone on your team approves. You choose, tool by tool.",
        },
        {
          id: "isolation",
          title: "Your data stays yours",
          body: "The database itself keeps each workspace apart, on every query.",
        },
        {
          id: "models",
          title: "Leading AI models, included",
          body: "Pick from Anthropic and OpenAI for each agent. Usage is part of your plan, with no keys to manage.",
        },
        {
          id: "sandbox",
          title: "Custom code, boxed in",
          body: "Your code runs in its own sandbox and cannot reach private network addresses.",
        },
        {
          id: "redaction",
          title: "Secrets stay out of the logs",
          body: "Keys, tokens and passwords are masked before anything is recorded.",
        },
      ],
      demo: {
        answer: "You have 14 days to return it.",
        source: "returns-policy.pdf",
        approve: "Approve",
        reject: "Reject",
        approved: "Approved",
        act: "Refund 250 SAR",
        workspaces: ["Oasis", "Palm", "Coral"],
        models: ["Claude", "GPT"],
        blocked: "Private address",
        allowed: "Your store's API",
        secret: "api_key",
      },
      link: "Read about security",
    },
    solutions: {
      title: "Give it a job",
      example: "Example workflow",
      kinds: { input: "Customer", action: "Agent", handoff: "Your team" },
    },
    closing: {
      title: "Paste a link. Meet your agent.",
      lead: "Bring your website and the hardest question your customers ask, then watch your own agent answer it.",
      demo: {
        url: "oasis-store.example",
        build: "Build my agent",
        hello: "Hi, I am the Oasis Store agent. I have read your site.",
        ask: "Which lamp suits a small desk?",
        answer: "The Noor lamp. It is 38 cm tall and in stock in white and black.",
      },
    },
  },
  ar: {
    tangle: {
      title: "رسالة بلا رد تعني عميلًا عند منافسك",
      lead: "يكتب العملاء في منتصف الليل وفي الإجازات وفي ذروة الزحام، وفريقك عالق في هذه العقدة.",
      knots: [
        {
          title: "كل قناة طابور وحدها",
          body: "تمتلئ رسائل واتساب وإنستجرام وماسنجر وموقعك كلٌّ على حدة، ولا أحد يرى العميل كاملًا.",
          channels: ["whatsapp", "instagram", "messenger", "web"],
        },
        {
          title: "الإجابة في مكان آخر",
          body: "السعر في جدول، والمخزون في نظامك، والسياسة في ملف. وينتظر العميل حتى يجدها أحد.",
          systems: ["odoo", "google-sheets", "shopify", "google-drive"],
        },
        {
          title: "العميل لن ينتظر",
          body: "يسألك مرة، ثم يسأل منافسك. والبيع لمن يرد أولًا.",
          questions: ["أين وصل طلبي؟", "هل يتوفر مقاس ٤٢؟", "هل من أحد؟"],
        },
      ],
    },
    suite: {
      title: "تابع كل محادثة، وتدخّل حين يلزم",
      lead: "المحادثة والعميل والصفقة جنبًا إلى جنب، فلا يضيع شيء بين ثلاث أدوات.",
      panels: [
        {
          id: "inbox",
          title: "صندوق واحد لوكيلك وفريقك",
          body: "تصل محادثات واتساب وإنستجرام وماسنجر وموقعك إلى قائمة واحدة. ترى ما يتولاه الوكيل، وتستلم المحادثة برد منك، ثم تعيدها إليه حين تنتهي.",
          points: ["إسناد وتأجيل وإنهاء", "ملاحظات خاصة لا يراها إلا فريقك", "رسائل متعثرة تراها وتعيد إرسالها"],
          alt: "صندوق الوارد في وكيلك: قائمة محادثات العملاء، ومحادثة مفتوحة حوّلها الوكيل إلى موظف، وبيانات العميل.",
        },
        {
          id: "deals",
          title: "المحادثة تتحول إلى صفقة",
          body: "يفتح الوكيل الصفقة، وينقلها بين مراحلك، ويكتب الخطوة التالية، وينشئ المهمة. ويبدأ فريق المبيعات يومه وهو يعرف بمن يتصل.",
          points: ["مسارات بيع بمراحلك أنت", "مراحل تطلب ما ينقص الصفقة", "مهام مع تذكير"],
          alt: "لوحة الصفقات في وكيلك: صفقات مفتوحة في خمس مراحل، مع قيمة كل صفقة وخطوتها التالية.",
        },
        {
          id: "webchat",
          title: "محادثة على موقعك تبدأ الكلام",
          body: "رسائل ترحيب تتغير بتغير الصفحة: مساعدة في المقاس عند المنتج، ورمز خصم عند الدفع. يصوغها الذكاء الاصطناعي من موقعك وبألوانك، ثم تنشر المحادثة بسطر كود واحد.",
          points: ["رسالة لكل صفحة", "شعارك وألوانك", "صفحة مستقلة تشاركها برابط"],
          alt: "إعدادات محادثة الموقع: اسمها وترحيبها، وبجانبها معاينة حية لرسالة تظهر على الموقع.",
        },
      ],
      sample: "شاشات حقيقية من وكيلك ببيانات تجريبية.",
    },
    capabilities: {
      title: "وكيل ذكاء اصطناعي بُني ليُتمّ المهمة",
      lead: "سبعة فروق بين الوكيل وروبوت الدردشة.",
      previous: "البطاقات السابقة",
      next: "البطاقات التالية",
      list: "ما يستطيعه وكيلك",
      cards: [
        {
          id: "architect",
          title: "صِفه وشاهده يتكوّن",
          body: "يكتب المعماري التعليمات والمتخصصين والأدوات. اطلب تعديلًا، فيعيد رسم الوكيل أمامك.",
          href: "/platform/studio/",
        },
        {
          id: "files",
          title: "يحفظ عملك عن ظهر قلب",
          body: "يقرأ موقعك وملفات PDF وWord وExcel، بالعربية والإنجليزية، ويبحث فيها عند كل إجابة.",
          href: "/platform/knowledge-bases/",
        },
        {
          id: "tools",
          title: "يعمل من داخل أنظمتك",
          body: "بطاقات جاهزة لأودو وZoho CRM وGoogle Sheets والبريد والتقويم. وغيرها يُربط عبر API أو MCP.",
          href: "/integrations/",
        },
        {
          id: "handoff",
          title: "القصة تنتقل مع المحادثة",
          body: "حين يلزم تدخل موظف، يصل إلى فريقك السبب والملخص وتنبيه بالبريد.",
          href: "/platform/human-handoff/",
        },
        {
          id: "followup",
          title: "يتابع حين يصمت العميل",
          body: "حدد مدة الانتظار، فيرسل الوكيل رسالة واحدة، ثم يسلّم المحادثة إلى فريقك.",
          href: "/solutions/sales/",
        },
        {
          id: "runs",
          title: "تعرف لماذا قال ما قال",
          body: "كل بحث واستدعاء وأداة، مع الوقت والاستهلاك. وإن أخطأت إجابة، وجدت الخطوة التي أخطأت.",
          href: "/platform/test-and-runs/",
        },
        {
          id: "versions",
          title: "انشر تعديلك، وتراجع متى شئت",
          body: "عدّل المسودة والوكيل المنشور يواصل عمله. انشرها حين تكتمل، وعُد إلى ما قبلها إن لزم.",
          href: "/platform/studio/",
        },
      ],
      demo: {
        files: [
          { name: "سياسة الاسترجاع", state: "جاهز" },
          { name: "قائمة الأسعار", state: "جاهز" },
          { name: "موقع متجر الواحة", state: "يقرأ الآن" },
        ],
        team: { lead: "وكيل الواحة", members: ["الطلبات", "الاسترجاع", "المبيعات"] },
        tools: ["بحث في أودو", "إضافة صف إلى جدول", "إرسال دعوة تقويم"],
        runs: [
          { name: "البحث في ملفاتك", time: "٠٫٤ ث", share: 0.22 },
          { name: "البحث عن الطلب", time: "٠٫٦ ث", share: 0.34 },
          { name: "كتابة الرد", time: "١٫٣ ث", share: 0.78 },
        ],
        handoff: {
          reason: "طلب العميل التحدث إلى شخص",
          summary: "وصل المصباح مكسورًا. الطلب ٤٧٩٠. يريد استرداد المبلغ.",
          to: "منى، خدمة العملاء",
        },
        followup: {
          quiet: "لم يرد العميل",
          wait: "٣٠ دقيقة",
          message: "هل ما زلت تفكر في اللون الأزرق؟ يمكنني حجزه لك.",
        },
        versions: [
          { name: "المسودة", state: "قيد التجربة" },
          { name: "الإصدار ١٢", state: "منشور", live: true },
          { name: "الإصدار ١١", state: "تراجع إليه" },
        ],
      },
    },
    engine: {
      title: "قدرة على التنفيذ، بشروطك أنت",
      lead: "وكيل يتعامل مع الطلبات والأموال لا بد أن تحكمه قواعد. وهذه القواعد جزء من المنصة نفسها.",
      cells: [
        {
          id: "sources",
          title: "يذكر مصدره",
          body: "كل إجابة من ملفاتك تحمل اسم الملف، فيتحقق منها أي شخص في فريقك.",
        },
        {
          id: "approval",
          title: "يستأذن قبل التنفيذ",
          body: "يؤكد العميل بنفسه، أو يوافق شخص من فريقك. وأنت تختار لكل أداة ما يناسبها.",
        },
        {
          id: "isolation",
          title: "بياناتك لك وحدك",
          body: "قاعدة البيانات نفسها تفصل كل مساحة عمل عن غيرها، في كل استعلام.",
        },
        {
          id: "models",
          title: "أقوى النماذج ضمن باقتك",
          body: "اختر لكل وكيل من نماذج Anthropic وOpenAI. الاستخدام ضمن باقتك، بلا مفاتيح تديرها.",
        },
        {
          id: "sandbox",
          title: "كودك في بيئة معزولة",
          body: "يعمل الكود المخصص بمعزل عن المنصة، ولا يصل إلى عناوين الشبكات الخاصة.",
        },
        {
          id: "redaction",
          title: "الأسرار لا تدخل السجلات",
          body: "تُخفى المفاتيح والرموز وكلمات المرور قبل تسجيل أي شيء.",
        },
      ],
      demo: {
        answer: "أمامك ١٤ يومًا لإرجاعه.",
        source: "سياسة الاسترجاع",
        approve: "موافقة",
        reject: "رفض",
        approved: "تمت الموافقة",
        act: "استرداد ٢٥٠ ريالًا",
        workspaces: ["الواحة", "النخلة", "المرجان"],
        models: ["Claude", "GPT"],
        blocked: "عنوان خاص",
        allowed: "واجهة متجرك",
        secret: "api_key",
      },
      link: "اقرأ عن الأمان",
    },
    solutions: {
      title: "اختر له وظيفة",
      example: "مثال على سير العمل",
      kinds: { input: "العميل", action: "الوكيل", handoff: "فريقك" },
    },
    closing: {
      title: "ضع رابط موقعك، وتعرّف إلى وكيلك",
      lead: "أحضر موقعك وأصعب سؤال يطرحه عملاؤك، وشاهد وكيلك أنت يجيب عنه.",
      demo: {
        url: "oasis-store.example",
        build: "ابنِ وكيلي",
        hello: "أهلًا، أنا وكيل متجر الواحة، وقد قرأت موقعك.",
        ask: "أي مصباح يناسب مكتبًا صغيرًا؟",
        answer: "مصباح نور: ارتفاعه ٣٨ سم، ومتوفر بالأبيض والأسود.",
      },
    },
  },
};
