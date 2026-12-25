/**
 * Integrations the catalogue names but nobody can connect yet (ADR-143). Each is shown with "Soon" and
 * without a button. When one is built it moves to `CATALOG` in `model.ts` and leaves this list.
 * `also` holds the names people type for it in Arabic, for the search. Logos: `public/product-logos/<id>.svg`.
 */
export interface Coming {
  id: string;
  /** As its owner writes it, in every language. */
  name: string;
  also?: string;
  about: { en: string; ar: string };
}

export const COMING = {
  channels: [
    {
      id: "line",
      name: "LINE",
      about: { en: "Answer customers in Japan, Thailand and Taiwan", ar: "أجب عملاءك في اليابان وتايلاند وتايوان" },
    },
    {
      id: "viber",
      name: "Viber",
      also: "فايبر",
      about: { en: "Answer messages sent to your Viber bot", ar: "أجب الرسائل المرسلة إلى حسابك على فايبر" },
    },
    {
      id: "wechat",
      name: "WeChat",
      also: "وي تشات",
      about: { en: "Answer customers on WeChat", ar: "أجب عملاءك على وي تشات" },
    },
    {
      id: "tiktok",
      name: "TikTok",
      also: "تيك توك",
      about: { en: "Answer TikTok direct messages", ar: "أجب الرسائل الخاصة على تيك توك" },
    },
    { id: "x", name: "X", also: "تويتر", about: { en: "Answer direct messages on X", ar: "أجب الرسائل الخاصة على X" } },
    {
      id: "discord",
      name: "Discord",
      also: "ديسكورد",
      about: { en: "Answer your community on Discord", ar: "أجب مجتمعك على ديسكورد" },
    },
    {
      id: "twilio",
      name: "Twilio SMS",
      also: "رسائل نصية",
      about: { en: "Answer text messages", ar: "أجب الرسائل النصية القصيرة" },
    },
  ],
  crm: [
    {
      id: "hubspot",
      name: "HubSpot",
      also: "هاب سبوت",
      about: { en: "Contacts, companies and deals", ar: "جهات الاتصال والشركات والصفقات" },
    },
    {
      id: "salesforce",
      name: "Salesforce",
      also: "سيلزفورس",
      about: { en: "Leads, accounts and opportunities", ar: "العملاء المحتملون والحسابات والفرص" },
    },
    {
      id: "microsoft-dynamics",
      name: "Dynamics 365",
      also: "مايكروسوفت دايناميكس",
      about: {
        en: "Sales and service records in Microsoft Dynamics",
        ar: "سجلات المبيعات والخدمة في مايكروسوفت دايناميكس",
      },
    },
    { id: "attio", name: "Attio", about: { en: "Companies, people and lists", ar: "الشركات والأشخاص والقوائم" } },
  ],
  erp: [
    {
      id: "sap",
      name: "SAP",
      also: "ساب",
      about: { en: "Orders, stock and business partners", ar: "الطلبات والمخزون وشركاء العمل" },
    },
    {
      id: "erpnext",
      name: "ERPNext",
      also: "إي آر بي نكست",
      about: { en: "Orders, invoices and stock", ar: "الطلبات والفواتير والمخزون" },
    },
    {
      id: "quickbooks",
      name: "QuickBooks",
      also: "كويك بوكس",
      about: { en: "Customers, invoices and payments", ar: "العملاء والفواتير والمدفوعات" },
    },
    { id: "xero", name: "Xero", also: "زيرو", about: { en: "Contacts and invoices", ar: "جهات الاتصال والفواتير" } },
    { id: "sage", name: "Sage", also: "سيج", about: { en: "Accounts and invoices", ar: "الحسابات والفواتير" } },
  ],
  store: [
    {
      id: "salla",
      name: "Salla",
      also: "سلة",
      about: { en: "Products, orders and shipments", ar: "المنتجات والطلبات والشحنات" },
    },
    {
      id: "shopify",
      name: "Shopify",
      also: "شوبيفاي",
      about: { en: "Products, orders and customers", ar: "المنتجات والطلبات والعملاء" },
    },
    {
      id: "woocommerce",
      name: "WooCommerce",
      also: "ووكومرس",
      about: { en: "Products and orders on WordPress", ar: "المنتجات والطلبات على ووردبريس" },
    },
    {
      id: "bigcommerce",
      name: "BigCommerce",
      also: "بيج كومرس",
      about: { en: "Catalogue, orders and customers", ar: "الكتالوج والطلبات والعملاء" },
    },
    {
      id: "prestashop",
      name: "PrestaShop",
      also: "بريستاشوب",
      about: { en: "Products, orders and stock", ar: "المنتجات والطلبات والمخزون" },
    },
    { id: "wix", name: "Wix", also: "ويكس", about: { en: "Store products and orders", ar: "منتجات المتجر وطلباته" } },
  ],
  payments: [
    {
      id: "stripe",
      name: "Stripe",
      also: "سترايب",
      about: { en: "Payment links, charges and refunds", ar: "روابط الدفع والمدفوعات والمبالغ المستردة" },
    },
    {
      id: "paypal",
      name: "PayPal",
      also: "باي بال",
      about: { en: "Payments and invoices", ar: "المدفوعات والفواتير" },
    },
    { id: "square", name: "Square", also: "سكوير", about: { en: "Payments and bookings", ar: "المدفوعات والحجوزات" } },
  ],
  shipping: [
    {
      id: "dhl",
      name: "DHL",
      also: "دي إتش إل",
      about: { en: "Shipment status and delivery dates", ar: "حالة الشحنة ومواعيد التسليم" },
    },
    {
      id: "fedex",
      name: "FedEx",
      also: "فيديكس",
      about: { en: "Shipment status and delivery dates", ar: "حالة الشحنة ومواعيد التسليم" },
    },
    {
      id: "ups",
      name: "UPS",
      also: "يو بي إس",
      about: { en: "Shipment status and delivery dates", ar: "حالة الشحنة ومواعيد التسليم" },
    },
  ],
  support: [
    {
      id: "zendesk",
      name: "Zendesk",
      also: "زينديسك",
      about: { en: "Open and update support tickets", ar: "فتح تذاكر الدعم وتحديثها" },
    },
    {
      id: "intercom",
      name: "Intercom",
      also: "إنتركوم",
      about: { en: "Conversations and contacts", ar: "المحادثات وجهات الاتصال" },
    },
    {
      id: "help-scout",
      name: "Help Scout",
      also: "هيلب سكاوت",
      about: { en: "Conversations and saved replies", ar: "المحادثات والردود المحفوظة" },
    },
    {
      id: "front",
      name: "Front",
      also: "فرونت",
      about: { en: "Shared inboxes and assignments", ar: "صناديق البريد المشتركة وتوزيعها" },
    },
    {
      id: "chatwoot",
      name: "Chatwoot",
      also: "شات ووت",
      about: { en: "Conversations and contacts", ar: "المحادثات وجهات الاتصال" },
    },
  ],
  calendar: [
    {
      id: "google-calendar",
      name: "Google Calendar",
      also: "تقويم جوجل",
      about: { en: "Free times and bookings", ar: "المواعيد المتاحة والحجوزات" },
    },
    {
      id: "calendly",
      name: "Calendly",
      also: "كاليندلي",
      about: { en: "Booking pages and events", ar: "صفحات الحجز والمواعيد" },
    },
    { id: "cal-com", name: "Cal.com", about: { en: "Booking pages and events", ar: "صفحات الحجز والمواعيد" } },
    {
      id: "google-meet",
      name: "Google Meet",
      also: "جوجل ميت",
      about: { en: "Meeting links for bookings", ar: "روابط الاجتماعات للحجوزات" },
    },
    {
      id: "zoom",
      name: "Zoom",
      also: "زووم",
      about: { en: "Meeting links for bookings", ar: "روابط الاجتماعات للحجوزات" },
    },
  ],
  files: [
    {
      id: "google-drive",
      name: "Google Drive",
      also: "جوجل درايف",
      about: { en: "Files as knowledge for agents", ar: "ملفات تصبح معرفة للوكلاء" },
    },
    {
      id: "google-docs",
      name: "Google Docs",
      also: "مستندات جوجل",
      about: { en: "Documents as knowledge for agents", ar: "مستندات تصبح معرفة للوكلاء" },
    },
    {
      id: "microsoft-excel",
      name: "Microsoft Excel",
      also: "إكسل",
      about: { en: "Read and update workbooks", ar: "قراءة المصنفات وتحديثها" },
    },
    {
      id: "sharepoint",
      name: "SharePoint",
      also: "شيربوينت",
      about: { en: "Company files as knowledge", ar: "ملفات الشركة كمعرفة للوكلاء" },
    },
    {
      id: "dropbox",
      name: "Dropbox",
      also: "دروب بوكس",
      about: { en: "Files as knowledge for agents", ar: "ملفات تصبح معرفة للوكلاء" },
    },
    { id: "notion", name: "Notion", also: "نوشن", about: { en: "Pages and databases", ar: "الصفحات وقواعد البيانات" } },
    {
      id: "airtable",
      name: "Airtable",
      also: "إيرتيبل",
      about: { en: "Read and update records", ar: "قراءة السجلات وتحديثها" },
    },
    { id: "typeform", name: "Typeform", also: "تايب فورم", about: { en: "Form answers", ar: "إجابات النماذج" } },
    {
      id: "google-forms",
      name: "Google Forms",
      also: "نماذج جوجل",
      about: { en: "Form answers", ar: "إجابات النماذج" },
    },
  ],
  team: [
    {
      id: "slack",
      name: "Slack",
      also: "سلاك",
      about: { en: "Alerts and handoffs in your channels", ar: "التنبيهات والتحويلات في قنواتك" },
    },
    {
      id: "microsoft-teams",
      name: "Microsoft Teams",
      also: "تيمز",
      about: { en: "Alerts and handoffs in your channels", ar: "التنبيهات والتحويلات في قنواتك" },
    },
    { id: "jira", name: "Jira", also: "جيرا", about: { en: "Open and follow issues", ar: "فتح المهام ومتابعتها" } },
    {
      id: "linear",
      name: "Linear",
      also: "لينير",
      about: { en: "Open and follow issues", ar: "فتح المهام ومتابعتها" },
    },
    {
      id: "asana",
      name: "Asana",
      also: "أسانا",
      about: { en: "Create and follow tasks", ar: "إنشاء المهام ومتابعتها" },
    },
    { id: "trello", name: "Trello", also: "تريلو", about: { en: "Cards and boards", ar: "البطاقات واللوحات" } },
    {
      id: "clickup",
      name: "ClickUp",
      also: "كليك أب",
      about: { en: "Create and follow tasks", ar: "إنشاء المهام ومتابعتها" },
    },
  ],
  marketing: [
    {
      id: "mailchimp",
      name: "Mailchimp",
      also: "ميل شيمب",
      about: { en: "Audiences and campaigns", ar: "القوائم البريدية والحملات" },
    },
    { id: "brevo", name: "Brevo", also: "بريفو", about: { en: "Contacts and campaigns", ar: "جهات الاتصال والحملات" } },
    {
      id: "meta",
      name: "Meta lead ads",
      also: "إعلانات فيسبوك",
      about: { en: "Leads from Facebook and Instagram forms", ar: "العملاء المحتملون من نماذج فيسبوك وإنستغرام" },
    },
    {
      id: "google-ads",
      name: "Google Ads",
      also: "إعلانات جوجل",
      about: { en: "Leads and conversions", ar: "العملاء المحتملون والتحويلات" },
    },
    {
      id: "google-analytics",
      name: "Google Analytics",
      also: "تحليلات جوجل",
      about: { en: "Visits that became conversations", ar: "الزيارات التي أصبحت محادثات" },
    },
  ],
  automation: [
    {
      id: "zapier",
      name: "Zapier",
      also: "زابير",
      about: { en: "Start a Zap from a conversation", ar: "ابدأ Zap من محادثة" },
    },
    {
      id: "make",
      name: "Make",
      also: "ميك",
      about: { en: "Start a scenario from a conversation", ar: "ابدأ سيناريو من محادثة" },
    },
    { id: "n8n", name: "n8n", about: { en: "Start a workflow from a conversation", ar: "ابدأ سير عمل من محادثة" } },
    { id: "github", name: "GitHub", also: "جيت هب", about: { en: "Issues and releases", ar: "المشكلات والإصدارات" } },
    {
      id: "wordpress",
      name: "WordPress",
      also: "ووردبريس",
      about: { en: "Pages and posts as knowledge", ar: "الصفحات والمقالات كمعرفة للوكلاء" },
    },
  ],
} as const satisfies Record<string, readonly Coming[]>;
