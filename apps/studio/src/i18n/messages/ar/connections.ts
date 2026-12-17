import type { connectionsEn } from "../connections";

/** Arabic for `connectionsEn` (Modern Standard Arabic). Loaded only when the Studio is in Arabic. */
export const connectionsAr: Record<keyof typeof connectionsEn, string> = {
  // List.
  "connections.channels.title": "الإجابة على قناة",
  "connections.channels.subtitle":
    "اربط هذا الوكيل بالأماكن التي يكتب لك فيها عملاؤك. تصل كل المحادثات إلى صندوق الوارد.",
  "connections.developers.title": "اتصالات المطورين",
  "connections.developers.subtitle": "أنظمة ترسل الرسائل إلى هذا الوكيل وتستقبل ردوده عبر webhook، من خلال Bridge API.",
  "connections.title": "التكاملات",
  "connections.description": "الأماكن التي يجيب فيها هذا الوكيل عملاءك، والأنظمة المتصلة به.",
  "connections.new": "اتصال جديد",
  "connections.empty.title": "لا توجد اتصالات بعد",
  "connections.empty.detail": "أنشئ اتصالًا لكل جسر، مثل محوّل Chatwoot، لتمنحه مفتاحًا وWebhook.",
  "connections.table": "الاتصالات",
  "connections.col.name": "الاسم",
  "connections.col.runs": "يشغّل",
  "connections.col.webhook": "عنوان Webhook",
  "connections.col.status": "الحالة",
  "connections.col.lastDelivery": "آخر تسليم",
  "connections.none": "لا يوجد",
  "connections.noneYet": "لا شيء بعد",

  // New connection dialog.
  "connections.create.title": "اتصال جديد",
  "connections.create.submit": "إنشاء الاتصال",
  "connections.create.secretTitle": "انسخ سر التوقيع",
  "connections.cancel": "إلغاء",
  "connections.field.name": "الاسم",
  "connections.field.name.help": "الجسر المخصّص له، مثل Chatwoot.",
  "connections.field.runs": "يشغّل",
  "connections.field.runs.help": "أي إصدار من الوكيل يجيب عن رسائل هذا الاتصال.",
  "connections.field.webhook": "عنوان URL للـ Webhook",
  "connections.field.webhook.help":
    "العنوان الذي تُرسل إليه ردود الوكيل وأحداثه. اختياري: من دونه، استطلع الردود أو انتظرها.",
  "connections.field.webhook.helpEdit": "اتركه فارغًا لإيقاف إرسال Webhooks.",

  // What a connection runs, and statuses.
  "connections.target.production": "الإصدار المنشور",
  "connections.target.draft": "المسودة",
  "connections.status.active": "نشط",
  "connections.status.paused": "متوقف مؤقتًا",
  "connections.status.disabled": "معطّل",
  "connections.delivery.delivered": "سُلِّم",
  "connections.delivery.pending": "في الانتظار",
  "connections.delivery.failed": "تُعاد المحاولة",
  "connections.delivery.dead": "فشل",

  // Events a webhook can receive.
  "connections.event.messageCreated": "الرسائل",
  "connections.event.messageCreated.help": "كل رسالة يرسلها الوكيل.",
  "connections.event.typing": "الكتابة",
  "connections.event.typing.help": "عندما يبدأ الوكيل العمل على رد وعندما يتوقف. لا تُعاد محاولته.",
  "connections.event.handoffRequested": "طلبات التحويل",
  "connections.event.handoffRequested.help": "عندما يحوّل الوكيل المحادثة إلى شخص.",
  "connections.event.conversationEnded": "انتهاء المحادثة",
  "connections.event.conversationEnded.help": "عندما تنتهي محادثة، وسبب انتهائها.",
  "connections.event.turnCompleted": "اكتمال الدور",
  "connections.event.turnCompleted.help": "عندما ينتهي الوكيل من الإجابة عن رسالة.",
  "connections.event.error": "الأخطاء",
  "connections.event.error.help": "عندما يفشل دور.",
  "connections.events": "الأحداث",

  // Delivery problems.
  "connections.error.webhookRejected.title": "لم تقبل نقطة نهاية Webhook الحدث",
  "connections.error.webhookRejected.fix":
    "اجعل نقطة النهاية تجيب بحالة 2xx خلال 10 ثوانٍ. تظهر حالة الاستجابة مع المحاولة.",
  "connections.error.webhookRedirected.title": "أجابت نقطة نهاية Webhook بإعادة توجيه",
  "connections.error.webhookRedirected.fix":
    "لا تتبع Webhooks عمليات إعادة التوجيه. اضبط عنوان URL للـ Webhook في الاتصال على العنوان النهائي.",
  "connections.error.webhookSecretMissing.title": "لا يوجد سر توقيع لهذا الاتصال",
  "connections.error.webhookSecretMissing.fix": "أنشئ سر توقيع للاتصال، ثم أعد إرسال الحدث.",
  "connections.error.webhookStale.title": "أُسقط حدث كتابة لأنه أقدم من أن يُرسل",
  "connections.error.webhookStale.fix": "لا حاجة إلى أي إجراء. أحداث الكتابة تُرسل قدر الإمكان.",
  "connections.error.fetchBlocked.title": "يشير عنوان Webhook إلى شبكة خاصة أو داخلية",
  "connections.error.fetchBlocked.fix": "استخدم عنوان https عامًا للـ Webhook.",
  "connections.error.fetchFailed.title": "تعذّر الوصول إلى نقطة نهاية Webhook",
  "connections.error.fetchFailed.fix": "تحقق من العنوان ومن أن الخدمة المستقبِلة تعمل.",
  "connections.error.rateLimited.title": "أُرسل عدد كبير جدًا من Webhooks في وقت واحد",
  "connections.error.rateLimited.fix": "لا حاجة إلى أي إجراء: يُرسل الحدث مجددًا وفق جدول إعادة المحاولة.",
  "connections.error.connectionDisabled.title": "عُطّل هذا الاتصال بعد تكرار فشل التسليم",
  "connections.error.connectionDisabled.fix": "أصلح نقطة النهاية المستقبِلة، ثم أعد تشغيل الاتصال.",

  // Shared pieces.
  "connections.shownOnce.description":
    "هذه هي المرة الوحيدة التي يظهر فيها. احفظه في مكان آمن، وإن فقدته فأنشئ واحدًا جديدًا.",
  "connections.copy": "نسخ",
  "connections.copied": "نُسخ",
  "connections.copyLabel": "نسخ {label}",
  "connections.done": "تم",

  // Detail header.
  "connections.all": "كل الاتصالات",
  "connections.detail.fallbackTitle": "الاتصال",
  "connections.detail.runs.production": "يشغّل الإصدار المنشور من هذا الوكيل.",
  "connections.detail.runs.draft": "يشغّل مسودة هذا الوكيل.",
  "connections.detail.nav": "الاتصال",
  "connections.tab.setup": "الإعداد",
  "connections.tab.deliveries": "التسليمات",
  "connections.tab.test": "الاختبار",
  "connections.paused.title": "هذا الاتصال متوقف مؤقتًا",
  "connections.paused.body": "ما زالت الرسائل تُقبل، لكن لا تُرسل أي Webhooks حتى تستأنفه.",
  "connections.pause": "إيقاف مؤقت",
  "connections.resume": "استئناف",
  "connections.disabled.fallbackTitle": "هذا الاتصال معطّل",
  "connections.disabled.count":
    "{count, plural, =0 {لم يتعذّر تسليم أي حدث.} one {تعذّر تسليم حدث واحد.} two {تعذّر تسليم حدثين متتاليين.} few {تعذّر تسليم # أحداث متتالية.} many {تعذّر تسليم # حدثًا متتاليًا.} other {تعذّر تسليم # حدث متتالٍ.}}",
  "connections.turnBackOn": "إعادة التشغيل",

  // Setup: settings.
  "connections.settings.title": "الاتصال",
  "connections.settings.description": "ما يشغّله هذا الجسر وإلى أين تُرسل Webhooks الخاصة به.",
  "connections.save": "حفظ التغييرات",

  // Setup: keys.
  "connections.keys.title": "المفاتيح",
  "connections.keys.description": "يرسل الجسر أحد هذه المفاتيح كرمز Bearer. لا يعمل كل مفتاح إلا مع هذا الاتصال.",
  "connections.keys.new": "مفتاح جديد",
  "connections.keys.empty.title": "لا توجد مفاتيح بعد",
  "connections.keys.empty.detail": "أنشئ مفتاحًا يستخدمه الجسر لاستدعاء هذا الوكيل.",
  "connections.keys.col.key": "المفتاح",
  "connections.keys.col.lastUsed": "آخر استخدام",
  "connections.keys.col.created": "تاريخ الإنشاء",
  "connections.col.actions": "الإجراءات",
  "connections.keys.never": "لم يُستخدم",
  "connections.keys.revoke": "إلغاء",
  "connections.keys.copyTitle": "انسخ المفتاح",
  "connections.keys.bridgeKey": "مفتاح الجسر",
  "connections.keys.create": "إنشاء المفتاح",
  "connections.keys.name.help": "مكان استخدامه، مثل محوّل بيئة الإنتاج.",
  "connections.keys.revoke.title": "إلغاء المفتاح «{name}»؟",
  "connections.keys.revoke.description": "يتوقف الجسر الذي يستخدمه عن العمل فورًا. لا يمكن التراجع عن ذلك.",
  "connections.keys.revoke.confirm": "إلغاء المفتاح",
  "connections.keys.revoke.sr": "تأكيد الإلغاء",

  // Setup: signing secret.
  "connections.secret.title": "سر التوقيع",
  "connections.secret.description": "يُوقَّع به كل Webhook. تحقق من التوقيع قبل أن تثق بأي Webhook.",
  "connections.secret.finish": "إنهاء التدوير",
  "connections.secret.rotate": "تدوير",
  "connections.secret.current": "الحالي",
  "connections.secret.previous": "السابق، ويظل يُرسل حتى تنهي التدوير",
  "connections.secret.rotating": "يوقّع السرّان كل Webhook. حدّث المستقبِل لديك إلى السر الجديد، ثم أنهِ التدوير.",
  "connections.secret.copyNew": "انسخ سر التوقيع الجديد",

  // Setup: examples.
  "connections.examples.title": "أمثلة",
  "connections.examples.description": "أرسل رسالة واحصل على الرد في استدعاء واحد، ثم تحقق من توقيعات Webhook.",
  "connections.examples.signatureTabs": "التحقق من التوقيع",
  "connections.examples.signatureIn": "التحقق من التوقيع بلغة {language}",

  // Deliveries.
  "connections.deliveries.title": "التسليمات",
  "connections.deliveries.description":
    "كل حدث أُرسل إلى Webhook، مع آخر محاولة له. يمكن إرسال الأحداث الفاشلة مرة أخرى.",
  "connections.deliveries.filter": "عرض",
  "connections.deliveries.filter.all": "الكل",
  "connections.deliveries.filter.dead": "الفاشلة",
  "connections.deliveries.empty.dead.title": "لا توجد أحداث فاشلة",
  "connections.deliveries.empty.dead.detail": "تظهر هنا الأحداث التي تعذّر تسليمها بعد كل محاولات الإعادة.",
  "connections.deliveries.empty.all.title": "لم يُرسل شيء بعد",
  "connections.deliveries.empty.all.detail": "تظهر الأحداث هنا بمجرد أن يرد الوكيل عبر هذا الاتصال.",
  "connections.deliveries.col.event": "الحدث",
  "connections.deliveries.col.conversation": "المحادثة",
  "connections.deliveries.col.attempts": "المحاولات",
  "connections.deliveries.col.response": "الاستجابة",
  "connections.deliveries.col.problem": "المشكلة",
  "connections.deliveries.test": "اختبار",
  "connections.deliveries.next": "التالية {when}",
  "connections.deliveries.sendAgain": "إرسال مجددًا",

  // Test.
  "connections.test.title": "حدث اختبار",
  "connections.test.description": "يرسل حدث اختبار موقّعًا إلى Webhook ويعرض ما أجاب به. لا يُخزَّن شيء.",
  "connections.test.send": "إرسال حدث اختبار",
  "connections.test.needsWebhook": "أضف عنوان URL للـ Webhook في تبويب الإعداد لإرسال حدث اختبار.",
  "connections.test.accepted.title": "قبل Webhook حدث الاختبار",
  "connections.test.accepted.body": "أجاب بالحالة {status} خلال {ms} ms.",
  "connections.test.failed.title": "لم يُسلَّم حدث الاختبار",
  "connections.test.answered": "أجاب بالحالة {status}.",
  "connections.message.title": "المراسلة كمستخدم",
  "connections.message.description":
    "يرسل رسالة عبر هذا الاتصال باسم مستخدم تجريبي ويعرض رد الوكيل. لا تُحتسب ضمن الحركة المباشرة.",
  "connections.message.field": "الرسالة",
  "connections.message.send": "إرسال",
  "connections.message.replies": "الردود",
  "connections.message.noReply": "لم يرد الوكيل.",
  "connections.message.noReplyHandedOff": "لم يرد الوكيل: المحادثة الآن مع شخص.",
};
