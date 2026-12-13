/**
 * What is wrong between an app's English and Arabic catalogues (ADR-102 §3), for each app's
 * catalogue test. Empty when they agree. TypeScript already makes Arabic a `Record` of the English
 * keys; this also catches an extra key, an empty message, a placeholder in one language and not the
 * other, copy left in English, and an exclamation mark (design system §3).
 */
export function catalogueIssues(
  en: Readonly<Record<string, string>>,
  ar: Readonly<Record<string, string>>,
  options: { notArabic?: readonly string[]; capitals?: readonly string[] } = {},
): string[] {
  const issues: string[] = [];
  const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort().join(",");
  const exempt = new Set(options.notArabic ?? []);
  for (const key of Object.keys(ar)) if (!(key in en)) issues.push(`${key}: in Arabic only`);
  for (const [key, english] of Object.entries(en)) {
    const arabic = ar[key];
    if (arabic === undefined) {
      issues.push(`${key}: missing in Arabic`);
      continue;
    }
    if (english.trim() === "") issues.push(`${key}: empty in English`);
    if (arabic.trim() === "") issues.push(`${key}: empty in Arabic`);
    if (placeholders(english) !== placeholders(arabic)) issues.push(`${key}: placeholders differ`);
    if (!exempt.has(key) && !/[؀-ۿ]/.test(arabic)) issues.push(`${key}: no Arabic script`);
    if (english.includes("!") || arabic.includes("!")) issues.push(`${key}: exclamation mark`);
    if (options.capitals !== undefined) {
      const allowed = new Set(options.capitals);
      for (const [word] of english.matchAll(/\b[A-Z]{3,}\b/g)) {
        if (!allowed.has(word)) issues.push(`${key}: shouted ${word}`);
      }
    }
  }
  return issues;
}
