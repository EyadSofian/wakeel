/** Arabic integration labels and text. Names stay in their brands' own spelling. */
import type { Integration, IntegrationCategory, IntegrationStatus } from "../integrations";

export const CATEGORY_AR: Record<IntegrationCategory, string> = {
  "Inbox and support": "صناديق الوارد والدعم",
  Channels: "القنوات",
  Automation: "الأتمتة",
  "CRM and ERP": "إدارة العملاء والموارد",
  Commerce: "التجارة",
  "Data and productivity": "البيانات والإنتاجية",
  "Model providers": "مزودو النماذج",
  "Developer and scheduling": "المطورون والمواعيد",
};

export const STATUS_LABEL_AR: Record<IntegrationStatus, string> = {
  ready: "جاهز للاستخدام",
  api: "ربط عبر API",
  "on-request": "يُضاف عند الطلب",
};

export const STATUS_HELP_AR: Record<IntegrationStatus, string> = {
  ready: "يعمل اليوم دون كود مخصص: محوّل مرجعي مختبر أو نموذج في سجل المنصة.",
  api: "يُربط عبر Bridge API أو webhooks أو واجهة المنصة البرمجية، ونجهّزه معك.",
  "on-request": "نضيف نماذج هذا المزود لمساحة عملك عندما تطلب.",
};

const METHOD_AR: Record<string, string> = {
  inbox: "عبر صندوقك الوارد أو مزودك الذي يتصل بـ Bridge API.",
  api: "الوكيل يستدعي واجهة النظام البرمجية بأداة طلب HTTP عبر خدمة الخروج الآمن، والنظام يرسل الأحداث إلى Bridge API.",
  webhook: "وكيلك يستدعي webhook في مسار الأتمتة لديك، والمسار يعيد الاتصال بـ Bridge API.",
  model: "نضيف نماذج هذا المزود إلى سجل النماذج، واستخدامها مشمول في باقتك.",
};

/** Short Arabic summaries by integration id; entries without one use their category's sentence. */
const SUMMARY_AR: Record<string, string> = {
  chatwoot: "شغّل وكيلك داخل صندوق Chatwoot مع التسليم لموظفيك.",
  "respond-io": "استخدم وكيلك كوكيل خلف مساحة respond.io.",
  whatsapp: "تواصل مع عملائك على واتساب عبر صندوقك أو مزودك.",
  instagram: "رد على رسائل إنستجرام المباشرة عبر صندوقك.",
  messenger: "رد على محادثات ماسنجر عبر صندوقك.",
  facebook: "رد على رسائل وتعليقات صفحات فيسبوك.",
  youtube: "صِغ ردودًا على التعليقات عبر YouTube Data API.",
  telegram: "شغّل وكيلًا على تيليجرام.",
  n8n: "شغّل مسارات n8n من المحادثة واستقبل الأحداث.",
  odoo: "ابحث عن العملاء وأنشئ فرص بيع أو تذاكر في Odoo.",
  hubspot: "أنشئ جهات اتصال وصفقات من المحادثات المؤهلة.",
  shopify: "تحقق من الطلبات والمنتجات في متجر Shopify.",
  salla: "تحقق من طلبات متجر سلة.",
  zid: "تحقق من طلبات متجر زد.",
  "google-sheets": "أضف صفوفًا واقرأ بيانات من جدول بيانات.",
  "google-drive": "غذِّ قاعدة المعرفة من مستندات Drive.",
  gmail: "أرسل رسائل متابعة من المحادثة.",
  openai: "نماذج محادثة وتضمين من OpenAI، مشمولة في باقتك.",
  anthropic: "نماذج Claude من Anthropic، مشمولة في باقتك.",
  "google-gemini": "نماذج Gemini لوكلائك، تُضاف عند الطلب.",
  "rest-api": "استدعِ أنظمتك من الوكيل بأمان.",
};

const CATEGORY_SENTENCE_AR: Record<IntegrationCategory, string> = {
  "Inbox and support": "اربط محادثات فريق الدعم بوكيلك.",
  Channels: "تواصل مع العملاء على هذه القناة عبر صندوقك.",
  Automation: "شغّل مسارات الأتمتة من المحادثة.",
  "CRM and ERP": "اقرأ وأنشئ السجلات من المحادثات.",
  Commerce: "تحقق من الطلبات والمنتجات في متجرك.",
  "Data and productivity": "اقرأ واكتب البيانات من المحادثة.",
  "Model providers": "نماذج هذا المزود لوكلائك، تُضاف عند الطلب.",
  "Developer and scheduling": "أنشئ مهام وحجوزات من المحادثات.",
};

export function summaryAr(i: Integration): string {
  return SUMMARY_AR[i.id] ?? CATEGORY_SENTENCE_AR[i.category];
}

export function methodAr(i: Integration): string {
  if (i.category === "Model providers" && i.status !== "ready") return METHOD_AR["model"] ?? "";
  if (i.category === "Inbox and support" || i.category === "Channels") return METHOD_AR["inbox"] ?? "";
  if (i.category === "Automation") return METHOD_AR["webhook"] ?? "";
  return METHOD_AR["api"] ?? "";
}

/** Arabic detail pages: steps, needs and limits for the entries that have a page. */
export const DETAIL_AR: Record<string, NonNullable<Integration["detail"]>> = {
  chatwoot: {
    howItWorks: [
      "Chatwoot يرسل الرسائل الواردة إلى المحوّل عبر webhook وكيل الدردشة.",
      "المحوّل يمررها إلى اتصال Bridge الخاص بوكيلك مع مفاتيح عدم التكرار.",
      "الردود تعود للمحوّل كـ webhooks موقّعة وتُنشر في المحادثة: نص واختيارات وبطاقات وروابط.",
      "عند التحويل يضيف المحوّل ملاحظة خاصة بالسبب، ويفتح المحادثة ويعيّن الفريق ويضيف وسمًا.",
      "إعادة المحادثة لحالة الانتظار تنهي التحويل، وحلّها ينهي المحادثة.",
    ],
    prerequisites: [
      "حساب Chatwoot (سحابي أو مستضاف ذاتيًا) بصلاحية إنشاء وكلاء الدردشة.",
      "مكان لتشغيل حاوية المحوّل، وRedis اختياريًا.",
      "اتصال Bridge على وكيلك بمفتاحه وسرّ التوقيع.",
    ],
    limits: [
      "المحوّل كود مرجعي تشغّله بنفسك، وليس تكاملًا رسميًا من Chatwoot.",
      "الاختيارات تتحول لقائمة مرقمة في القنوات التي لا تدعم أزرار Chatwoot.",
    ],
  },
  "respond-io": {
    howItWorks: [
      "مسار أو webhook في respond.io يرسل كل رسالة لخدمة صغيرة أو أداة أتمتة.",
      "الخدمة ترسل الرسالة إلى Bridge API وتستلم الرد بـ webhook موقّع أو بالانتظار.",
      "ترسل الرد عبر واجهة الرسائل في respond.io.",
      "عند حدث التسليم تعيّن جهة الاتصال لموظف في respond.io وتوقف الوكيل.",
    ],
    prerequisites: [
      "باقة respond.io تتضمن الوصول إلى API والـ webhooks.",
      "خادم أو أداة أتمتة لتشغيل الربط بين الواجهتين.",
    ],
    limits: ["نبني الربط ونشغّله معك."],
  },
  whatsapp: {
    howItWorks: [
      "رقم WhatsApp Business Platform متصل بصندوق أو مزود تختاره، مثل صندوق Chatwoot.",
      "الصندوق يرسل كل رسالة لوكيلك عبر Bridge API أو محوّل Chatwoot المرجعي.",
      "الردود تعود عبر الصندوق نفسه الذي يوصلها على واتساب وفق قواعده، مثل نافذة خدمة العملاء وقوالب الرسائل.",
      "التسليم يعيّن المحادثة لموظف في ذلك الصندوق.",
    ],
    prerequisites: [
      "حساب WhatsApp Business Platform ورقم هاتف، مُعد مع Meta أو عبر مزود.",
      "صندوق أو مزود يدعم WhatsApp Cloud API.",
    ],
    limits: [
      "وكيلك لا يتصل بواتساب مباشرة وليس شريكًا لـ Meta.",
      "لا نستخدم أتمتة غير رسمية لجلسات واتساب.",
      "رسوم Meta وسياساتها تطبق عبر مزودك.",
    ],
  },
  n8n: {
    howItWorks: [
      "أنشئ مسار n8n يبدأ بعقدة Webhook.",
      "في وكيلك، أعطِ الوكيل أداة طلب HTTP ترسل إلى ذلك الـ webhook عبر خدمة الخروج الآمن.",
      "المسار ينفذ العمل في أنظمتك الأخرى: حفظ ملاحظة، إرسال بريد، إنشاء موعد.",
      "إن احتاج المسار مراسلة المستخدم لاحقًا يستدعي Bridge API بمعرّف المحادثة.",
    ],
    prerequisites: ["نسخة n8n متاحة على الإنترنت عبر HTTPS.", "عنوان الـ webhook محفوظ كإعداد للوكيل لا داخل الكود."],
    limits: [
      "العناوين الخاصة محجوبة بخدمة الخروج؛ يجب أن يكون الـ webhook متاحًا للعامة.",
      "وكيلك لا يشغّل n8n ولا يتضمن ميزاته.",
    ],
  },
  odoo: {
    howItWorks: [
      "أنشئ مستخدمًا في Odoo للوكيل بالصلاحيات اللازمة فقط ومفتاح API.",
      "أداة طلب HTTP تستدعي واجهة Odoo الخارجية عبر خدمة الخروج لقراءة السجلات أو إنشائها، مثل فرصة بيع.",
      "احفظ مفتاح Odoo كسرّ للوكيل فلا يظهر في التعليمات أو السجلات أو التشغيلات.",
      "أتمتة في Odoo تستطيع استدعاء Bridge API لإرسال متابعة.",
    ],
    prerequisites: ["إصدار وباقة Odoo تسمح بالوصول للواجهة الخارجية.", "نسخة Odoo متاحة على الإنترنت عبر HTTPS."],
    limits: ["نكتب الاستدعاءات التي تحتاجها معك."],
  },
  hubspot: {
    howItWorks: [
      "أنشئ تطبيقًا خاصًا في HubSpot بالصلاحيات اللازمة فقط مثل جهات الاتصال والصفقات.",
      "أداة طلب HTTP تستدعي واجهة HubSpot عبر خدمة الخروج برمز التطبيق المحفوظ كسرّ للوكيل.",
      "استدعاءات معتادة: البحث عن جهة اتصال بالبريد، إنشاء جهة اتصال، إنشاء صفقة بملخص المحادثة.",
    ],
    prerequisites: ["حساب HubSpot بصلاحية إنشاء تطبيقات خاصة."],
    limits: ["حدود واجهة HubSpot تطبق على حسابك."],
  },
  shopify: {
    howItWorks: [
      "أنشئ تطبيقًا مخصصًا في لوحة Shopify بصلاحية قراءة ما يحتاجه الوكيل مثل الطلبات والمنتجات.",
      "أداة طلب HTTP تستدعي Admin API عبر خدمة الخروج برمز الوصول المحفوظ كسرّ للوكيل.",
      "الوكيل يطلب رقم الطلب والبريد ويبحث عنه ويرد بحالته.",
      "أي تغيير في الطلب يذهب لموظف عبر التسليم.",
    ],
    prerequisites: ["متجر Shopify وصلاحية إنشاء تطبيقات مخصصة."],
    limits: ["الوكيل لا يستقبل مدفوعات ولا يغيّر الطلبات وحده في هذا النمط."],
  },
  "google-sheets": {
    howItWorks: [
      "أداة طلب HTTP ترسل الصف إلى webhook في n8n أو Make أو Zapier، والمسار يضيفه إلى الملف.",
      "للبيانات التي يقرؤها الوكيل كثيرًا مثل الأسعار، استخدم جدولًا في وكيلك وزامنه من الملف بأداة الأتمتة.",
    ],
    prerequisites: ["حساب Google وأداة أتمتة فيها خطوة Google Sheets."],
    limits: ["نجهّز الربط معك."],
  },
  openai: {
    howItWorks: [
      "لا إعداد مطلوب: تعمل نماذج OpenAI بحساب وكيلك لدى المزود، فلا يُحفظ أي مفتاح API في مساحة عملك.",
      "اختر نموذج محادثة من OpenAI لكل وكيل، وتستخدم قواعد المعرفة نموذج التضمين من OpenAI.",
      "يُسجَّل الاستخدام لكل جولة ويُحتسب ردودًا ذكية ضمن باقتك.",
    ],
    prerequisites: ["لا شيء غير باقتك في وكيلك."],
    limits: ["يمكن اختيار نماذج OpenAI المدرجة في السجل فقط.", "يُحتسب استخدام النماذج ضمن الردود الذكية في باقتك."],
  },
  anthropic: {
    howItWorks: [
      "لا إعداد مطلوب: تعمل نماذج Claude بحساب وكيلك لدى المزود، فلا يُحفظ أي مفتاح API في مساحة عملك.",
      "اختر نموذج Claude لكل وكيل.",
      "Anthropic لا تقدم نماذج تضمين، فقواعد المعرفة تستخدم نموذج تضمين من مزود آخر مدرج.",
    ],
    prerequisites: ["لا شيء غير باقتك في وكيلك."],
    limits: ["يمكن اختيار نماذج Claude المدرجة في السجل فقط.", "يُحتسب استخدام النماذج ضمن الردود الذكية في باقتك."],
  },
  "google-gemini": {
    howItWorks: [
      "طبقة النماذج في المنصة تتضمن محوّل Google بالفعل.",
      "أخبرنا بنماذج Gemini التي تريدها؛ نضيفها للسجل بأسعار وحدود موثقة.",
      "بعدها تختار Gemini لأي وكيل، والاستخدام مشمول في باقتك.",
    ],
    prerequisites: ["لا شيء غير باقتك في وكيلك."],
    limits: ["تُضاف Gemini عند الطلب بعد التحقق من أسعارها وحدودها."],
  },
  "rest-api": {
    howItWorks: [
      "اعرض البيانات أو الإجراء الذي يحتاجه الوكيل كنقطة HTTPS تملكها بمصادقتها الخاصة.",
      "أداة طلب HTTP على الوكيل تستدعيها عبر خدمة الخروج الآمن.",
      "احفظ المفاتيح كأسرار للوكيل؛ لا تُكتب في التعليمات أو السجلات أو التشغيلات.",
      "نظامك يستطيع بدء المحادثات أو متابعتها باستدعاء Bridge API.",
    ],
    prerequisites: ["نقطة HTTPS متاحة على الإنترنت."],
    limits: [
      "العناوين الخاصة والداخلية محجوبة بخدمة الخروج.",
      "لا تعطِ الوكيل وصولًا مباشرًا لقاعدة البيانات؛ ضع واجهة ضيقة أمام بياناتك.",
    ],
  },
};
