/**
 * Arabic catalogue (ADR-066 WP3). Typed as `Record<MessageKey, string>`, so adding a key to `en`
 * without translating it here fails `pnpm check` rather than falling back silently at runtime.
 *
 * Modern Standard Arabic, which both Egyptian and Gulf readers read without friction. Interface
 * copy only: the brand lockup stays bilingual by design.
 */
import type { MessageKey } from "./en";

export const ar: Record<MessageKey, string> = {
  "brand.name": "Wakeelk",
  "brand.nameAr": "وكيلك",

  "auth.hero.heading": "وكلاء يعملون بأسلوب فريقك.",
  "auth.hero.description": "ابنِ وكيلك، جرّبه على محادثات حقيقية، وشغّله بالعربية والإنجليزية.",

  "auth.language.label": "اللغة",
  "auth.theme.toLight": "التبديل إلى المظهر الفاتح",
  "auth.theme.toDark": "التبديل إلى المظهر الداكن",
  "auth.password.show": "إظهار كلمة المرور",
  "auth.password.hide": "إخفاء كلمة المرور",

  "auth.signIn.heading": "مرحبًا بعودتك",
  "auth.signIn.subtitle": "سجّل الدخول إلى مساحة عملك في وكيلك",
  "auth.signIn.email": "البريد الإلكتروني",
  "auth.signIn.password": "كلمة المرور",
  "auth.signIn.remember": "تذكرني",
  "auth.signIn.forgot": "هل نسيت كلمة المرور؟",
  "auth.signIn.submit": "تسجيل الدخول",
  "auth.signOut.action": "تسجيل الخروج",
  "auth.signOut.pending": "جارٍ تسجيل الخروج…",
  "auth.signIn.pending": "جارٍ تسجيل الدخول…",
  "auth.signIn.social": "أو تابع باستخدام",
  "auth.signIn.withGoogle": "المتابعة باستخدام Google",
  "auth.signIn.withGithub": "المتابعة باستخدام GitHub",
  "auth.signIn.createQuestion": "جديد في وكيلك؟",
  "auth.signIn.createAction": "إنشاء حساب",

  "auth.signUp.heading": "أنشئ حسابك",
  "auth.signUp.subtitle": "ابدأ ببناء الوكلاء على وكيلك",
  "auth.signUp.name": "الاسم الكامل",
  "auth.signUp.email": "البريد الإلكتروني",
  "auth.signUp.password": "كلمة المرور",
  "auth.signUp.passwordHelp": "٨ أحرف على الأقل.",
  "auth.signUp.confirm": "تأكيد كلمة المرور",
  "auth.signUp.confirmHelp": "أعد كتابة كلمة المرور نفسها.",
  "auth.signUp.submit": "إنشاء حساب",
  "auth.signUp.pending": "جارٍ إنشاء حسابك…",
  "auth.signUp.haveAccountQuestion": "لديك حساب بالفعل؟",
  "auth.signUp.haveAccountAction": "تسجيل الدخول",

  "auth.forgot.heading": "إعادة تعيين كلمة المرور",
  "auth.forgot.subtitle": "سنرسل إليك رابطًا لاختيار كلمة مرور جديدة",
  "auth.forgot.email": "البريد الإلكتروني",
  "auth.forgot.submit": "إرسال رابط إعادة التعيين",
  "auth.forgot.pending": "جارٍ الإرسال…",
  "auth.forgot.sentHeading": "تحقق من بريدك الإلكتروني",
  "auth.forgot.sentBody":
    "إذا كان هناك حساب مرتبط بـ {email}، فسيصلك رابط إعادة التعيين. تنتهي صلاحية الرابط خلال ساعة.",
  "auth.forgot.back": "العودة إلى تسجيل الدخول",

  "auth.reset.heading": "اختر كلمة مرور جديدة",
  "auth.reset.subtitle": "ستحل كلمة المرور الجديدة محل القديمة على كل الأجهزة",
  "auth.reset.password": "كلمة المرور الجديدة",
  "auth.reset.confirm": "تأكيد كلمة المرور الجديدة",
  "auth.reset.submit": "حفظ كلمة المرور الجديدة",
  "auth.reset.pending": "جارٍ الحفظ…",
  "auth.reset.doneHeading": "تم تغيير كلمة المرور",
  "auth.reset.doneBody": "سجّل الدخول بكلمة المرور الجديدة.",
  "auth.reset.invalidHeading": "هذا الرابط لم يعد صالحًا",
  "auth.reset.invalidBody": "تنتهي صلاحية روابط إعادة التعيين بعد ساعة ويمكن استخدامها مرة واحدة. اطلب رابطًا جديدًا.",
  "auth.reset.requestNew": "طلب رابط جديد",

  "auth.verify.heading": "تأكيد بريدك الإلكتروني",
  "auth.verify.subtitle": "أرسلنا رابط تأكيد إلى {email}",
  "auth.verify.resend": "إعادة إرسال الرابط",
  "auth.verify.pending": "جارٍ الإرسال…",
  "auth.verify.resent": "رابط جديد في طريقه إليك.",
  "auth.verify.doneHeading": "تم تأكيد البريد الإلكتروني",
  "auth.verify.doneBody": "تم تأكيد عنوان بريدك الإلكتروني.",
  "auth.verify.continue": "متابعة",
  "auth.verify.invalidHeading": "هذا الرابط لم يعد صالحًا",
  "auth.verify.invalidBody": "تنتهي صلاحية روابط التأكيد بعد ساعة. اطلب رابطًا جديدًا.",

  "auth.newWorkspace.heading": "مساحة عمل جديدة",
  "auth.newWorkspace.subtitle": "تضم مساحة العمل وكلاءك وقواعد معرفتك ومحادثاتك",
  "auth.newWorkspace.name": "الاسم",
  "auth.newWorkspace.nameHelp": "عادةً اسم شركتك أو فريقك.",
  "auth.newWorkspace.slug": "العنوان",
  "auth.newWorkspace.slugHelp": "حروف إنجليزية صغيرة وأرقام وشرطات.",
  "auth.newWorkspace.submit": "إنشاء مساحة العمل",
  "auth.newWorkspace.pending": "جارٍ الإنشاء…",

  "auth.invite.heading": "الانضمام إلى مساحة العمل",
  "auth.invite.subtitle": "تمت دعوتك إلى مساحة عمل في وكيلك",
  "auth.invite.body": "سيمنحك الانضمام الدور الذي أُرسلت به الدعوة.",
  "auth.invite.submit": "الانضمام إلى مساحة العمل",
  "auth.invite.pending": "جارٍ الانضمام…",

  // Two-step verification (ADR-066 §D).
  "auth.mfa.challengeHeading": "التحقق بخطوتين",
  "auth.mfa.challengeSubtitle": "أدخل الرمز من تطبيق المصادقة",
  "auth.mfa.code": "رمز من ستة أرقام",
  "auth.mfa.verify": "تحقق",
  "auth.mfa.pending": "جارٍ التحقق…",
  "auth.mfa.useRecovery": "استخدم رمز استرداد بدلًا من ذلك",
  "auth.mfa.useCode": "استخدم تطبيق المصادقة بدلًا من ذلك",
  "auth.mfa.recoveryCode": "رمز الاسترداد",
  "auth.mfa.recoveryHeading": "استخدام رمز استرداد",
  "auth.mfa.recoverySubtitle": "كل رمز يعمل مرة واحدة",
  "auth.error.mfaInvalid": "هذا الرمز غير صحيح. تتغير الرموز كل ٣٠ ثانية.",
  "auth.error.required": "هذا الحقل مطلوب.",
  "auth.error.invalidEmail": "أدخل بريدًا إلكترونيًا صحيحًا.",
  "auth.error.passwordTooShort": "استخدم ٨ أحرف على الأقل.",
  "auth.error.passwordMismatch": "كلمتا المرور غير متطابقتين.",
  "auth.error.invalidCredentials": "البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق منهما وحاول مرة أخرى.",
  "auth.error.tooManyAttempts": "محاولات تسجيل دخول كثيرة. انتظر دقيقة وحاول مرة أخرى.",

  "common.retry": "حاول مرة أخرى",
  "common.dismiss": "إغلاق",
};
