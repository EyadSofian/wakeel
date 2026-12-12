import type { MessageKey } from "./en";

/**
 * The Arabic catalogue. Same keys as `en.ts`, which a test proves, so a new string cannot ship in
 * one language only.
 *
 * Written as Arabic, not translated word for word from the English: an administrative screen reads
 * badly when it is. Numbers stay in Western digits because the figures are compared with the
 * database and with Railway's own dashboards.
 */
export const ar: Record<MessageKey, string> = {
  // Shell
  "app.name": "لوحة الإدارة",
  "app.signedInAs": "مسجّل الدخول باسم {email}",
  "app.role": "الدور: {role}",
  "app.openStudio": "فتح الاستوديو",
  "app.themeLight": "التبديل إلى المظهر الفاتح",
  "app.themeDark": "التبديل إلى المظهر الداكن",
  "app.lightTheme": "المظهر الفاتح",
  "app.darkTheme": "المظهر الداكن",
  "app.theme": "المظهر",
  "app.language": "اللغة",

  // Navigation
  "nav.overview": "نظرة عامة",
  "nav.users": "المستخدمون",
  "nav.workspaces": "مساحات العمل",
  "nav.trials": "التجارب",
  "nav.plans": "الخطط والأسعار",
  "nav.subscriptions": "الاشتراكات",
  "nav.integrations": "التكاملات",
  "nav.admins": "المسؤولون والأدوار",
  "nav.audit": "سجل التغييرات",
  "nav.settings": "الإعدادات",
  "nav.groupPlatform": "المنصة",
  "nav.groupBusiness": "الأعمال",
  "nav.groupSystem": "النظام",
  "nav.noPermission": "دورك لا يتضمن هذا",

  // Shared states
  "state.loading": "جارٍ التحميل…",
  "state.empty": "لا يوجد ما يُعرض بعد",
  "state.errorTitle": "لم يتم التحميل",
  "state.retry": "إعادة المحاولة",
  "state.search": "بحث",
  "state.searchPlaceholder": "ابحث بالاسم أو البريد",
  "state.searchWorkspaces": "ابحث بالاسم أو المعرّف",
  "state.clear": "مسح",
  "state.next": "التالي",
  "state.previous": "السابق",
  "state.page": "صفحة {page}",
  "state.noResults": "لا نتائج تطابق «{term}»",
  "state.cancel": "إلغاء",
  "state.close": "إغلاق",

  // Access
  "access.deniedTitle": "لا تملك صلاحية الدخول إلى لوحة الإدارة",
  "access.deniedBody": "هذه المنطقة لمسؤولي المنصة. إذا كنت تحتاجها، اطلب من أحدهم منحك الصلاحية.",
  "access.mfaTitle": "شغّل المصادقة بخطوتين",
  "access.mfaBody": "الإدارة تتطلب المصادقة بخطوتين. شغّلها من إعدادات حسابك ثم عُد إلى هنا.",
  "access.mfaAction": "فتح إعدادات الحساب",
  "access.signInTitle": "سجّل الدخول للمتابعة",
  "access.signInAction": "الانتقال لتسجيل الدخول",

  // Overview
  "overview.title": "نظرة عامة",
  "overview.subtitle": "حالة المنصة الآن",
  "overview.users": "الحسابات",
  "overview.verifiedUsers": "عناوين مؤكّدة",
  "overview.workspaces": "مساحات العمل",
  "overview.activeTrials": "تجارب جارية",
  "overview.admins": "المسؤولون",
  "overview.greeting.morning": "صباح الخير، {name}",
  "overview.greeting.afternoon": "طاب يومك، {name}",
  "overview.greeting.evening": "مساء الخير، {name}",
  "overview.greetingPlain.morning": "صباح الخير",
  "overview.greetingPlain.afternoon": "طاب يومك",
  "overview.greetingPlain.evening": "مساء الخير",
  "overview.signups": "التسجيلات",
  "overview.signupsChart": "التسجيلات يوميًا خلال آخر 7 أيام",
  "overview.weekTotals": "{signups} تسجيلًا · {workspaces} مساحة عمل جديدة هذا الأسبوع",
  "overview.noSignups": "لا تسجيلات خلال آخر 7 أيام",
  "overview.byPlan": "مساحات العمل حسب الخطة",
  "overview.planShare": "{count} · ‏{percent}٪",
  "overview.latestAudit": "أحدث الإجراءات الإدارية",
  "overview.openAudit": "فتح سجل التغييرات",
  "overview.countsOnly": "أعداد فقط. لا تُقرأ أي بيانات للعملاء لإنتاج هذه الصفحة.",

  // Users
  "users.title": "المستخدمون",
  "users.subtitle": "كل حساب على المنصة",
  "users.email": "البريد",
  "users.name": "الاسم",
  "users.verified": "مؤكّد",
  "users.twoFactor": "خطوتان",
  "users.workspaces": "مساحات العمل",
  "users.created": "تاريخ الانضمام",
  "users.yes": "نعم",
  "users.no": "لا",

  // Workspaces
  "workspaces.title": "مساحات العمل",
  "workspaces.subtitle": "كل مساحة عمل، مع خطتها وتجربتها",
  "workspaces.name": "الاسم",
  "workspaces.slug": "المعرّف",
  "workspaces.plan": "الخطة",
  "workspaces.members": "الأعضاء",
  "workspaces.trial": "التجربة",
  "workspaces.created": "تاريخ الإنشاء",
  "workspaces.noTrial": "لا شيء",
  "workspaces.open": "فتح",

  // One workspace
  "workspace.title": "مساحة العمل",
  "workspace.back": "كل مساحات العمل",
  "workspace.entitlement": "تستحق",
  "workspace.entitlementSource": "بسبب",
  "workspace.source.grant": "منحة من مسؤول",
  "workspace.source.trial": "تجربة جارية",
  "workspace.source.plan": "خطتها المحفوظة",
  "workspace.source.none": "لا شيء — الخطة المجانية",
  "workspace.trialEnds": "تنتهي التجربة {when}",
  "workspace.trialStatus": "حالة التجربة",
  "workspace.trialExtended": "مُدّدت {count} مرات، بمجموع {hours} ساعة",

  // Trials
  "trial.activate": "بدء تجربة",
  "trial.activateTitle": "بدء تجربة 48 ساعة",
  "trial.activateBody": "تعمل التجربة 48 ساعة من الآن وتمنح مساحة العمل الخطة التي تختارها.",
  "trial.plan": "الخطة",
  "trial.extend": "تمديد",
  "trial.extendTitle": "تمديد هذه التجربة",
  "trial.extendBody": "يضيف وقتًا إلى موعد الانتهاء الحالي. يمكن تمديد التجربة ثلاث مرات، وبمجموع 14 يومًا.",
  "trial.hours": "عدد الساعات المضافة",
  "trial.terminate": "إنهاء الآن",
  "trial.terminateTitle": "إنهاء التجربة الآن",
  "trial.terminateBody": "تفقد مساحة العمل قدرات التجربة فورًا. لا يُحذف شيء ويحتفظ الأعضاء بوصولهم.",
  "trial.reason": "السبب",
  "trial.reasonHelp": "يُسجّل في سجل التغييرات. ‏8 أحرف على الأقل.",
  "trial.status.active": "جارية",
  "trial.status.expired": "انتهت",
  "trial.status.terminated": "أُنهيت مبكرًا",
  "trial.status.converted": "تحوّلت إلى خطة",

  // Subscriptions and grants
  "subs.title": "الاشتراكات",
  "subs.subtitle": "ما تستحقه كل مساحة عمل، وسبب ذلك",
  "subs.notBilling": "لا تستقبل وكيلك مدفوعات بعد. كل ما هنا تجربة أو منحة من مسؤول، ولا منحة تعني دفعًا.",
  "subs.grants": "المنح",
  "subs.grant": "منح خطة",
  "subs.grantTitle": "منح خطة بدون دفع",
  "subs.grantBody":
    "يمنح مساحة العمل خطة بدون أي دفع — تجربة موسّعة، أو حسن نية، أو اتفاق يُفوتر خارج المنصة. يُسجّل كمنحة، وليس كدفع.",
  "subs.grantReason": "السبب",
  "subs.grantReasonHelp": "مطلوب، ويُسجّل في سجل التغييرات. ‏8 أحرف على الأقل.",
  "subs.grantExpires": "تنتهي في",
  "subs.grantExpiresHelp": "اتركه فارغًا لمنحة بلا نهاية.",
  "subs.openEndedWarning": "هذه المنحة بلا تاريخ انتهاء. تبقى سارية حتى يسحبها أحدهم.",
  "subs.revoke": "سحب",
  "subs.revokeTitle": "سحب هذه المنحة",
  "subs.revokeBody": "تفقد مساحة العمل الخطة التي منحتها هذه المنحة. وتبقى المنحة في السجل.",
  "subs.granted": "مُنحت",
  "subs.expires": "تنتهي",
  "subs.revoked": "سُحبت",
  "subs.never": "بلا تاريخ انتهاء",
  "subs.by": "بواسطة",

  // Admins and roles
  "admins.title": "المسؤولون والأدوار",
  "admins.subtitle": "من يستطيع التصرف في المنصة، وما يسمح به دوره",
  "admins.showRevoked": "إظهار المسحوبة",
  "admins.grant": "منح صلاحية",
  "admins.grantTitle": "منح صلاحية إدارية",
  "admins.grantBody": "يحتاج الشخص إلى عنوان بريد مؤكّد، وإلى تشغيل المصادقة بخطوتين قبل أن يتمكن من التصرف.",
  "admins.userId": "معرّف المستخدم",
  "admins.roleLabel": "الدور",
  "admins.note": "ملاحظة",
  "admins.revoke": "سحب",
  "admins.revokeTitle": "سحب الصلاحية الإدارية",
  "admins.revokeBody": "يحتفظ بحسابه ومساحات عمله، ويفقد لوحة الإدارة.",
  "admins.cannotSelf": "لا يمكنك تغيير صلاحيتك أنت",
  "admins.mfaMissing": "المصادقة بخطوتين متوقفة، فلا يستطيع هذا المسؤول التصرف بعد",
  "admins.roles": "الأدوار",
  "admins.permissions": "الصلاحيات",
  "admins.builtin": "مدمج",
  "admins.builtinHelp": "لا يمكن تعديل الأدوار المدمجة.",

  // Audit
  "audit.title": "سجل التغييرات",
  "audit.subtitle": "كل تغيير إداري، الأحدث أولًا",
  "audit.when": "الوقت",
  "audit.who": "من",
  "audit.action": "الإجراء",
  "audit.permission": "بصلاحية",
  "audit.target": "الهدف",
  "audit.workspace": "مساحة العمل",
  "audit.appendOnly": "يُضاف إليه فقط. لا يمكن تعديل أو حذف أي سطر هنا.",

  // Plans
  "plans.title": "الخطط والأسعار",
  "plans.subtitle": "الكتالوج الذي تقرأ منه صفحة الأسعار العامة",
  "plans.notBuilt": "كتالوج الخطط غير مبني بعد",
  "plans.notBuiltBody": "الجداول موجودة في الترحيل 0025 والتصميم في ADR-078 §6. تأتي الشاشات مع واجهة الكتالوج.",

  // Integrations
  "integrations.title": "التكاملات",
  "integrations.notBuilt": "سجل التكاملات غير مبني بعد",
  "integrations.notBuiltBody": "الموقع العام يسرد التكاملات المدعومة حاليًا. ويأتي سجل المنصة بعد ذلك.",

  // Settings
  "settings.title": "الإعدادات",
  "settings.notBuilt": "إعدادات المنصة غير قابلة للتعديل بعد",
  "settings.notBuiltBody": "جدول platform_settings موجود، ومدة التجربة تُقرأ من الإعدادات بالفعل. وتأتي الشاشة بعدها.",
};
