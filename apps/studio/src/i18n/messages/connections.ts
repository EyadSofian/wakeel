/**
 * Connections list and detail (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const connectionsEn = {
  // List.
  "connections.title": "Integrations",
  "connections.description": "Each bridge that sends messages to this bot and receives its replies by webhook.",
  "connections.new": "New connection",
  "connections.empty.title": "No connections yet",
  "connections.empty.detail":
    "Create one for each bridge, such as your Chatwoot adapter, to give it a key and a webhook.",
  "connections.table": "Connections",
  "connections.col.name": "Name",
  "connections.col.runs": "Runs",
  "connections.col.webhook": "Webhook",
  "connections.col.status": "Status",
  "connections.col.lastDelivery": "Last delivery",
  "connections.none": "None",
  "connections.noneYet": "None yet",

  // New connection dialog.
  "connections.create.title": "New connection",
  "connections.create.submit": "Create connection",
  "connections.create.secretTitle": "Copy the signing secret",
  "connections.cancel": "Cancel",
  "connections.field.name": "Name",
  "connections.field.name.help": "The bridge it is for, for example Chatwoot.",
  "connections.field.runs": "Runs",
  "connections.field.runs.help": "Which version of the bot answers this connection's messages.",
  "connections.field.webhook": "Webhook URL",
  "connections.field.webhook.help":
    "Where the bot's replies and events are sent. Optional: without one, poll or wait for replies.",
  "connections.field.webhook.helpEdit": "Leave empty to stop sending webhooks.",

  // What a connection runs, and statuses.
  "connections.target.production": "Published version",
  "connections.target.draft": "Draft",
  "connections.status.active": "Active",
  "connections.status.paused": "Paused",
  "connections.status.disabled": "Turned off",
  "connections.delivery.delivered": "Delivered",
  "connections.delivery.pending": "Waiting",
  "connections.delivery.failed": "Retrying",
  "connections.delivery.dead": "Failed",

  // Events a webhook can receive.
  "connections.event.messageCreated": "Messages",
  "connections.event.messageCreated.help": "Every message the bot sends.",
  "connections.event.typing": "Typing",
  "connections.event.typing.help": "When the bot starts and stops working on a reply. Not retried.",
  "connections.event.handoffRequested": "Handoff requests",
  "connections.event.handoffRequested.help": "When the bot hands the conversation to a person.",
  "connections.event.conversationEnded": "Conversation ended",
  "connections.event.conversationEnded.help": "When a conversation ends, and why.",
  "connections.event.turnCompleted": "Turn finished",
  "connections.event.turnCompleted.help": "When the bot has finished answering a message.",
  "connections.event.error": "Errors",
  "connections.event.error.help": "When a turn fails.",
  "connections.events": "Events",

  // Delivery problems. Webhook codes match errors.ts; the egress codes are worded for a webhook.
  "connections.error.webhookRejected.title": "The webhook endpoint did not accept the event",
  "connections.error.webhookRejected.fix":
    "Make the endpoint answer with a 2xx status within 10 seconds. The response status is shown with the attempt.",
  "connections.error.webhookRedirected.title": "The webhook endpoint answered with a redirect",
  "connections.error.webhookRedirected.fix":
    "Webhooks do not follow redirects. Set the connection's webhook URL to the final address.",
  "connections.error.webhookSecretMissing.title": "This connection has no signing secret",
  "connections.error.webhookSecretMissing.fix": "Generate a signing secret for the connection, then replay the event.",
  "connections.error.webhookStale.title": "A typing event was dropped because it was too old to send",
  "connections.error.webhookStale.fix": "Nothing to do. Typing events are best-effort.",
  "connections.error.fetchBlocked.title": "The webhook address points to a private or internal network",
  "connections.error.fetchBlocked.fix": "Use a public https address for the webhook.",
  "connections.error.fetchFailed.title": "The webhook endpoint could not be reached",
  "connections.error.fetchFailed.fix": "Check the address and that the receiving service is up.",
  "connections.error.rateLimited.title": "Too many webhooks were sent at once",
  "connections.error.rateLimited.fix": "Nothing to do: the event is sent again on the retry schedule.",
  "connections.error.connectionDisabled.title": "This connection is turned off after repeated delivery failures",
  "connections.error.connectionDisabled.fix": "Fix the receiving endpoint, then turn the connection back on.",

  // Shared pieces.
  "connections.shownOnce.description":
    "This is the only time it is shown. Store it somewhere safe; if it is lost, make a new one.",
  "connections.copy": "Copy",
  "connections.copied": "Copied",
  "connections.copyLabel": "Copy {label}",
  "connections.done": "Done",

  // Detail header.
  "connections.all": "All connections",
  "connections.detail.fallbackTitle": "Connection",
  "connections.detail.runs.production": "Runs the published version of this bot.",
  "connections.detail.runs.draft": "Runs the draft of this bot.",
  "connections.detail.nav": "Connection",
  "connections.tab.setup": "Setup",
  "connections.tab.deliveries": "Deliveries",
  "connections.tab.test": "Test",
  "connections.paused.title": "This connection is paused",
  "connections.paused.body": "Messages are still accepted, but no webhooks are sent until you resume it.",
  "connections.pause": "Pause",
  "connections.resume": "Resume",
  "connections.disabled.fallbackTitle": "This connection is turned off",
  "connections.disabled.count":
    "{count, plural, one {# event in a row could not be delivered.} other {# events in a row could not be delivered.}}",
  "connections.turnBackOn": "Turn back on",

  // Setup: settings.
  "connections.settings.title": "Connection",
  "connections.settings.description": "What this bridge runs and where its webhooks go.",
  "connections.save": "Save changes",

  // Setup: keys.
  "connections.keys.title": "Keys",
  "connections.keys.description":
    "The bridge sends one of these as a bearer token. Each key works only for this connection.",
  "connections.keys.new": "New key",
  "connections.keys.empty.title": "No keys yet",
  "connections.keys.empty.detail": "Create a key for the bridge to call this bot with.",
  "connections.keys.col.key": "Key",
  "connections.keys.col.lastUsed": "Last used",
  "connections.keys.col.created": "Created",
  "connections.col.actions": "Actions",
  "connections.keys.never": "Never",
  "connections.keys.revoke": "Revoke",
  "connections.keys.copyTitle": "Copy the key",
  "connections.keys.bridgeKey": "Bridge key",
  "connections.keys.create": "Create key",
  "connections.keys.name.help": "Where it is used, for example the production adapter.",
  "connections.keys.revoke.title": 'Revoke key "{name}"?',
  "connections.keys.revoke.description": "The bridge using it stops working at once. This cannot be undone.",
  "connections.keys.revoke.confirm": "Revoke key",
  "connections.keys.revoke.sr": "Confirm revoking",

  // Setup: signing secret.
  "connections.secret.title": "Signing secret",
  "connections.secret.description": "Every webhook is signed with it. Check the signature before trusting a webhook.",
  "connections.secret.finish": "Finish rotation",
  "connections.secret.rotate": "Rotate",
  "connections.secret.current": "Current",
  "connections.secret.previous": "Previous, still sent until you finish the rotation",
  "connections.secret.rotating":
    "Both secrets sign every webhook. Update your receiver to the new one, then finish the rotation.",
  "connections.secret.copyNew": "Copy the new signing secret",

  // Setup: examples.
  "connections.examples.title": "Examples",
  "connections.examples.description": "Send a message and get the reply in one call, then check webhook signatures.",
  "connections.examples.signatureTabs": "Signature check",
  "connections.examples.signatureIn": "Signature check in {language}",

  // Deliveries.
  "connections.deliveries.title": "Deliveries",
  "connections.deliveries.description":
    "Each event sent to the webhook, with its latest attempt. Failed events can be sent again.",
  "connections.deliveries.filter": "Show",
  "connections.deliveries.filter.all": "All",
  "connections.deliveries.filter.dead": "Failed",
  "connections.deliveries.empty.dead.title": "No failed events",
  "connections.deliveries.empty.dead.detail": "Events that could not be delivered after every retry appear here.",
  "connections.deliveries.empty.all.title": "Nothing sent yet",
  "connections.deliveries.empty.all.detail": "Events appear here once the bot replies on this connection.",
  "connections.deliveries.col.event": "Event",
  "connections.deliveries.col.conversation": "Conversation",
  "connections.deliveries.col.attempts": "Attempts",
  "connections.deliveries.col.response": "Response",
  "connections.deliveries.col.problem": "Problem",
  "connections.deliveries.test": "Test",
  "connections.deliveries.next": "Next {when}",
  "connections.deliveries.sendAgain": "Send again",

  // Test.
  "connections.test.title": "Test event",
  "connections.test.description":
    "Sends a signed test event to the webhook and shows what it answered. Nothing is stored.",
  "connections.test.send": "Send test event",
  "connections.test.needsWebhook": "Add a webhook URL on the Setup tab to send a test event.",
  "connections.test.accepted.title": "The webhook accepted the test event",
  "connections.test.accepted.body": "It answered {status} in {ms} ms.",
  "connections.test.failed.title": "The test event was not delivered",
  "connections.test.answered": "It answered {status}.",
  "connections.message.title": "Message as a user",
  "connections.message.description":
    "Sends a message through this connection as a test user and shows the bot's reply. Not counted as live traffic.",
  "connections.message.field": "Message",
  "connections.message.send": "Send",
  "connections.message.replies": "Replies",
  "connections.message.noReply": "The bot did not reply.",
  "connections.message.noReplyHandedOff": "The bot did not reply: the conversation is with a person.",
} as const;

export const connectionsAr: Record<keyof typeof connectionsEn, string> = {
  // List.
  "connections.title": "التكاملات",
  "connections.description": "كل جسر يرسل الرسائل إلى هذا الوكيل ويتلقى ردوده عبر Webhook.",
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
