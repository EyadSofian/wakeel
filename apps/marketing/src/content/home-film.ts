import type { Locale } from "../i18n";

/**
 * The hero film (owner, 2026-12-24): six shots of one story in a fictional business. The examples fit any trade (owner: general, not one shop's goods). Files are dropped
 * in and become an agent; it sorts the inbox, answers a customer, opens the deal and creates the task. Every step is
 * something the product does today (claims.ts). Each edition speaks its own language only.
 */
export type Tint = "turquoise" | "blue" | "orange" | "ink";
export type FilmChannel = "whatsapp" | "instagram" | "messenger" | "web";

export interface FilmCopy {
  /** What the film shows, for readers who cannot see it. */
  label: string;
  play: string;
  pause: string;
  store: string;
  /** Files are thrown in and learned. */
  drop: {
    title: string;
    zone: string;
    busy: string;
    learned: string;
    files: readonly { name: string; note: string; kind: "pdf" | "sheet" | "doc" | "site"; tint: Tint }[];
  };
  /** The agent is ready and takes its channels. */
  ready: { name: string; state: string; line: string; channels: readonly { id: FilmChannel; name: string }[] };
  inbox: {
    search: string;
    rail: readonly [string, string, string, string];
    tabs: readonly string[];
    heads: readonly [string, string, string, string];
    group: string;
    sorted: string;
    busy: string;
    /** In the order they arrive; `rank` is the place the agent gives each one. */
    rows: readonly {
      text: string;
      who: string;
      initials: string;
      channel: FilmChannel;
      label: string;
      tint: Tint;
      urgency: string;
      flag: "high" | "mid" | "low";
      rank: number;
    }[];
  };
  act: {
    tabs: readonly string[];
    who: string;
    initials: string;
    time: string;
    ask: string;
    agent: string;
    badge: string;
    busy: string;
    done: string;
    cards: readonly { icon: "places" | "price" | "deal"; title: string; note: string; tint: Tint }[];
  };
  deal: {
    title: string;
    by: string;
    columns: readonly { name: string; tint: Tint; cards: readonly { name: string; who: string; value: string }[] }[];
    card: { name: string; who: string; value: string };
  };
  task: {
    title: string;
    by: string;
    heads: readonly [string, string, string];
    fresh: { name: string; who: string; initials: string; when: string };
    rows: readonly { name: string; who: string; initials: string; when: string; tint: Tint }[];
  };
}

const en: FilmCopy = {
  label:
    "A short film of Wakeelk at work: files are dropped in, they become an agent, the agent sorts the inbox, answers a customer asking for a price for 50 people, opens the deal and creates the task.",
  play: "Play the film",
  pause: "Pause the film",
  store: "Oasis",
  drop: {
    title: "New agent",
    zone: "Drop your files here",
    busy: "Learning your files",
    learned: "Learned",
    files: [
      { name: "Price list", note: "Excel", kind: "sheet", tint: "turquoise" },
      { name: "Services guide", note: "PDF", kind: "pdf", tint: "orange" },
      { name: "Policies", note: "Word", kind: "doc", tint: "blue" },
      { name: "Your website", note: "Link", kind: "site", tint: "ink" },
    ],
  },
  ready: {
    name: "Oasis agent",
    state: "Live",
    line: "It knows your files. Now it takes your channels.",
    channels: [
      { id: "whatsapp", name: "WhatsApp" },
      { id: "instagram", name: "Instagram" },
      { id: "messenger", name: "Messenger" },
      { id: "web", name: "Website" },
    ],
  },
  inbox: {
    search: "Search",
    rail: ["Agents", "Inbox", "Deals", "Tasks"],
    tabs: ["All chats", "With the agent", "With your team", "Unassigned"],
    heads: ["Message", "Customer", "Topic", "Priority"],
    group: "Today",
    sorted: "Sorted by your agent",
    busy: "On it now",
    rows: [
      {
        text: "Can I move my booking?",
        who: "Sara",
        initials: "SA",
        channel: "instagram",
        label: "Bookings",
        tint: "turquoise",
        urgency: "Normal",
        flag: "low",
        rank: 2,
      },
      {
        text: "A price for 50 people?",
        who: "Omar",
        initials: "OK",
        channel: "whatsapp",
        label: "Sales",
        tint: "orange",
        urgency: "Urgent",
        flag: "high",
        rank: 0,
      },
      {
        text: "Thank you!",
        who: "Lina",
        initials: "LM",
        channel: "web",
        label: "Feedback",
        tint: "ink",
        urgency: "Low",
        flag: "low",
        rank: 3,
      },
      {
        text: "Where is my order?",
        who: "Nora",
        initials: "NS",
        channel: "messenger",
        label: "Orders",
        tint: "blue",
        urgency: "High",
        flag: "mid",
        rank: 1,
      },
    ],
  },
  act: {
    tabs: ["Chat", "Customer", "Deal", "Activity"],
    who: "Omar",
    initials: "OK",
    time: "9:41 pm",
    ask: "We are a team of 50. Do you have a price for companies?",
    agent: "Oasis agent",
    badge: "Agent",
    busy: "Checking your price list",
    done: "Yes, you get the company price. Nour will call you tomorrow at 10.",
    cards: [
      { icon: "places", title: "50 places", note: "Available", tint: "turquoise" },
      { icon: "price", title: "Company price", note: "From your price list", tint: "orange" },
      { icon: "deal", title: "Team of 50", note: "Deal opened", tint: "blue" },
    ],
  },
  deal: {
    title: "Sales",
    by: "Moved by your agent",
    columns: [
      { name: "New", tint: "blue", cards: [{ name: "Monthly plan", who: "Huda", value: "2,400 SAR" }] },
      { name: "Qualified", tint: "orange", cards: [{ name: "Yearly plan", who: "Rami", value: "8,100 SAR" }] },
      {
        name: "Won",
        tint: "turquoise",
        cards: [
          { name: "Team training", who: "Maha", value: "5,600 SAR" },
          { name: "Annual support", who: "Ziad", value: "3,900 SAR" },
        ],
      },
    ],
    card: { name: "Plan for 50 people", who: "Omar", value: "36,000 SAR" },
  },
  task: {
    title: "Tasks",
    by: "Created by your agent",
    heads: ["Task", "Owner", "Due"],
    fresh: { name: "Call Omar about his team", who: "Nour", initials: "NH", when: "Tomorrow, 10:00" },
    rows: [
      { name: "Send Rami the quote", who: "Khaled", initials: "KA", when: "Today", tint: "orange" },
      { name: "Confirm Maha's date", who: "Nour", initials: "NH", when: "Thursday", tint: "blue" },
      { name: "Send Huda the contract", who: "Mona", initials: "MS", when: "Sunday", tint: "turquoise" },
    ],
  },
};

const ar: FilmCopy = {
  label:
    "فيلم قصير لوكيلك وهو يعمل: تضع ملفاتك فتصبح وكيلًا، يرتّب الوارد، ويرد على عميل يسأل عن سعر لخمسين شخصًا، ثم يفتح الصفقة وينشئ المهمة.",
  play: "تشغيل الفيلم",
  pause: "إيقاف الفيلم",
  store: "الواحة",
  drop: {
    title: "وكيل جديد",
    zone: "ضع ملفاتك هنا",
    busy: "يتعلّم ملفاتك",
    learned: "تعلّمه",
    files: [
      { name: "قائمة الأسعار", note: "جدول", kind: "sheet", tint: "turquoise" },
      { name: "دليل الخدمات", note: "٤٨ صفحة", kind: "pdf", tint: "orange" },
      { name: "الأسئلة الشائعة", note: "مستند", kind: "doc", tint: "blue" },
      { name: "موقعك", note: "رابط", kind: "site", tint: "ink" },
    ],
  },
  ready: {
    name: "وكيل الواحة",
    state: "يعمل الآن",
    line: "تعلّم ملفاتك، والآن يستلم قنواتك.",
    channels: [
      { id: "whatsapp", name: "واتساب" },
      { id: "instagram", name: "إنستجرام" },
      { id: "messenger", name: "ماسنجر" },
      { id: "web", name: "موقعك" },
    ],
  },
  inbox: {
    search: "بحث",
    rail: ["الوكلاء", "الوارد", "الصفقات", "المهام"],
    tabs: ["كل المحادثات", "مع الوكيل", "مع فريقك", "غير مسندة"],
    heads: ["الرسالة", "العميل", "الموضوع", "الأولوية"],
    group: "اليوم",
    sorted: "رتّبها وكيلك",
    busy: "يتولاها الآن",
    rows: [
      {
        text: "هل يمكنني تغيير موعدي؟",
        who: "سارة",
        initials: "س",
        channel: "instagram",
        label: "حجوزات",
        tint: "turquoise",
        urgency: "عادية",
        flag: "low",
        rank: 2,
      },
      {
        text: "كم السعر لخمسين شخصًا؟",
        who: "عمر",
        initials: "ع",
        channel: "whatsapp",
        label: "مبيعات",
        tint: "orange",
        urgency: "عاجلة",
        flag: "high",
        rank: 0,
      },
      {
        text: "شكرًا لكم",
        who: "لينا",
        initials: "ل",
        channel: "web",
        label: "رأي",
        tint: "ink",
        urgency: "منخفضة",
        flag: "low",
        rank: 3,
      },
      {
        text: "أين وصل طلبي؟",
        who: "نورة",
        initials: "ن",
        channel: "messenger",
        label: "طلبات",
        tint: "blue",
        urgency: "مرتفعة",
        flag: "mid",
        rank: 1,
      },
    ],
  },
  act: {
    tabs: ["المحادثة", "العميل", "الصفقة", "النشاط"],
    who: "عمر",
    initials: "ع",
    time: "٩:٤١ م",
    ask: "نحن فريق من ٥٠ شخصًا. هل لديكم سعر للشركات؟",
    agent: "وكيل الواحة",
    badge: "وكيل",
    busy: "يراجع قائمة أسعارك",
    done: "نعم، لكم سعر الشركات. ستتصل بك نور غدًا في العاشرة.",
    cards: [
      { icon: "places", title: "٥٠ مقعدًا", note: "متاحة", tint: "turquoise" },
      { icon: "price", title: "سعر الشركات", note: "من قائمة أسعارك", tint: "orange" },
      { icon: "deal", title: "فريق من ٥٠", note: "فُتحت الصفقة", tint: "blue" },
    ],
  },
  deal: {
    title: "المبيعات",
    by: "نقلها وكيلك",
    columns: [
      { name: "جديدة", tint: "blue", cards: [{ name: "باقة شهرية", who: "هدى", value: "٢٬٤٠٠ ر.س" }] },
      { name: "مؤهلة", tint: "orange", cards: [{ name: "باقة سنوية", who: "رامي", value: "٨٬١٠٠ ر.س" }] },
      {
        name: "رابحة",
        tint: "turquoise",
        cards: [
          { name: "تدريب فريق", who: "مها", value: "٥٬٦٠٠ ر.س" },
          { name: "دعم سنوي", who: "زياد", value: "٣٬٩٠٠ ر.س" },
        ],
      },
    ],
    card: { name: "باقة لخمسين شخصًا", who: "عمر", value: "٣٦٬٠٠٠ ر.س" },
  },
  task: {
    title: "المهام",
    by: "أنشأها وكيلك",
    heads: ["المهمة", "المسؤول", "الموعد"],
    fresh: { name: "الاتصال بعمر بشأن باقة فريقه", who: "نور", initials: "ن", when: "غدًا، ١٠:٠٠" },
    rows: [
      { name: "إرسال عرض السعر إلى رامي", who: "خالد", initials: "خ", when: "اليوم", tint: "orange" },
      { name: "تأكيد الموعد مع مها", who: "نور", initials: "ن", when: "الخميس", tint: "blue" },
      { name: "إرسال العقد إلى هدى", who: "منى", initials: "م", when: "الأحد", tint: "turquoise" },
    ],
  },
};

export const homeFilm: Record<Locale, FilmCopy> = { en, ar };
