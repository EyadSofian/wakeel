import type { AiCardsKey } from "../ai-cards";

/** The AI task and image card settings in Modern Standard Arabic. */
export const aiCardsAr: Record<AiCardsKey, string> = {
  "aiCards.task.title": "مهمة ذكاء اصطناعي",
  "aiCards.task.task": "المهمة",
  "aiCards.task.extract": "استخراج حقول",
  "aiCards.task.classify": "تصنيف إلى فئات",
  "aiCards.task.translate": "ترجمة",
  "aiCards.task.summarize": "تلخيص",
  "aiCards.task.labels": "الفئات",
  "aiCards.task.labelsHelp": "فئتان أو أكثر تفصل بينها فواصل. الإجابة دائمًا واحدة منها.",
  "aiCards.task.fields": "الحقول",
  "aiCards.task.fieldsHelp":
    "حقل في كل سطر: اسم بحروف إنجليزية صغيرة، ثم نقطتان وما يحمله. أضف «(number)» أو «(yes/no)» لهذين النوعين.",
  "aiCards.task.language": "الترجمة إلى",
  "aiCards.task.length": "الطول",
  "aiCards.task.short": "قصير",
  "aiCards.task.medium": "متوسط",
  "aiCards.task.long": "طويل",
  "aiCards.task.instructions": "توجيه إضافي",
  "aiCards.task.instructionsHelp": "اختياري. معنى كل فئة أو طريقة التعامل مع الحالات الخاصة. النص نفسه يأتي من الوكيل.",
  "aiCards.task.note": "تعمل على نموذج الوكيل نفسه في استدعاء إضافي واحد، ويُحتسب مع استخدام الوكيل.",
  "aiCards.image.title": "صورة",
  "aiCards.image.provider": "نموذج الصور",
  "aiCards.image.openai": "OpenAI",
  "aiCards.image.google": "Google Gemini",
  "aiCards.image.size": "الشكل",
  "aiCards.image.square": "مربع",
  "aiCards.image.portrait": "طولي",
  "aiCards.image.landscape": "عرضي",
  "aiCards.image.style": "الأسلوب",
  "aiCards.image.styleHelp": "اختياري. الطابع الذي تحافظ عليه كل صورة، مثل ألوان علامتك أو أسلوب رسم مسطح.",
  "aiCards.image.note":
    "يمكن لكل رد إنشاء صورتين على الأكثر، ولمساحة العمل 100 صورة في الشهر. تُحتسب الصور في الاستخدام، ولا تُحتسب محادثات الاختبار في الفاتورة أبدًا.",
};
