import type { Page } from "@playwright/test";
import { ar } from "../src/i18n/messages/ar";
import { en, type MessageKey } from "../src/i18n/messages/en";
import { formatPlurals } from "../src/i18n/plural";

/**
 * A catalogue message in the page's own language. A shot's setup clicks the same control in the
 * English and the Arabic (`rtl`) state, so it names the control by its key, not by English words.
 */
export async function say(
  page: Page,
  key: MessageKey,
  params?: Readonly<Record<string, string | number>>,
): Promise<string> {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const locale = lang === "ar" ? "ar" : "en";
  const template = formatPlurals((locale === "ar" ? ar : en)[key], params, locale);
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => String(params?.[name] ?? whole));
}
