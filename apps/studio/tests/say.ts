import type { Page } from "@playwright/test";
import { agencyEn } from "../src/i18n/messages/agency";
import { ar as sharedAr } from "../src/i18n/messages/ar";
import { agencyAr } from "../src/i18n/messages/ar/agency";
import { en as sharedEn } from "../src/i18n/messages/en";
import { formatPlurals } from "../src/i18n/plural";

/** The words every visit loads, and those of the pages that bring their own. */
const en = { ...sharedEn, ...agencyEn };
const ar = { ...sharedAr, ...agencyAr };

/**
 * A catalogue message in the page's own language. A shot's setup clicks the same control in the
 * English and the Arabic (`rtl`) state, so it names the control by its key, not by English words.
 */
export async function say(
  page: Page,
  key: keyof typeof en,
  params?: Readonly<Record<string, string | number>>,
): Promise<string> {
  const lang = await page.evaluate(() => document.documentElement.lang);
  const locale = lang === "ar" ? "ar" : "en";
  const template = formatPlurals((locale === "ar" ? ar : en)[key], params, locale);
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => String(params?.[name] ?? whole));
}
