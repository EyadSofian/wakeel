/** Route-local catalogue: the AI task and image card settings (ADR-102 §3), loaded with Build. */
export const aiCardsEn = {
  "aiCards.task.title": "AI task",
  "aiCards.task.task": "Task",
  "aiCards.task.extract": "Extract fields",
  "aiCards.task.classify": "Classify into labels",
  "aiCards.task.translate": "Translate",
  "aiCards.task.summarize": "Summarise",
  "aiCards.task.labels": "Labels",
  "aiCards.task.labelsHelp": "Two or more, separated by commas. The answer is always one of them.",
  "aiCards.task.fields": "Fields",
  "aiCards.task.fieldsHelp":
    "One per line: a name in lower case, then a colon and what it holds. Add “(number)” or “(yes/no)” for those types.",
  "aiCards.task.language": "Translate into",
  "aiCards.task.length": "Length",
  "aiCards.task.short": "Short",
  "aiCards.task.medium": "Medium",
  "aiCards.task.long": "Long",
  "aiCards.task.instructions": "Extra guidance",
  "aiCards.task.instructionsHelp":
    "Optional. What a label means, or how to treat edge cases. The text itself comes from the agent.",
  "aiCards.task.note": "Runs on the agent's own model as one extra call, metered with the agent's usage.",
  "aiCards.image.title": "Image",
  "aiCards.image.provider": "Image model",
  "aiCards.image.openai": "OpenAI",
  "aiCards.image.google": "Google Gemini",
  "aiCards.image.size": "Shape",
  "aiCards.image.square": "Square",
  "aiCards.image.portrait": "Portrait",
  "aiCards.image.landscape": "Landscape",
  "aiCards.image.style": "Style",
  "aiCards.image.styleHelp":
    "Optional. The look every image keeps, such as your brand colours or a flat illustration style.",
  "aiCards.image.note":
    "Each reply can make up to 2 images, and a workspace up to 100 a month. Images are counted in usage; test chats are never billed.",
} as const;

export type AiCardsKey = keyof typeof aiCardsEn;
