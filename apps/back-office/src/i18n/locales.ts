/**
 * Locale identity and persistence (ADR-066 WP3), for the Back Office.
 *
 * The same rules and the same storage keys as the Studio, because both are served from one origin
 * and a person's choice should carry between them. Kept free of React and of the DOM so the boot
 * script, the router and unit tests all read the same rules.
 */

export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** The document direction each locale is written in. */
export const DIRECTION: Record<Locale, "ltr" | "rtl"> = { en: "ltr", ar: "rtl" };

/** What each locale calls itself; a language menu never translates its own options. */
export const ENDONYM: Record<Locale, string> = { en: "English", ar: "العربية" };

/** The short form the top bar's language switch shows (ADR-098), in the language itself. */
export const SHORT_NAME: Record<Locale, string> = { en: "EN", ar: "ع" };

/**
 * Shared with the inline boot script in index.html; changing it here means changing it there.
 *
 * Deliberately the Studio key. The Back Office is served from the same origin, so somebody who
 * chose Arabic in the Studio should not have to choose it again at /admin.
 */
export const LOCALE_STORAGE_KEY = "wakeel-studio-locale";

/** The part of `Storage` this module uses. Injected so the logic needs no DOM to test. */
export interface LocaleStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The browser's `localStorage`, or null where there is none (tests, SSR, disabled storage). */
export function browserStore(): LocaleStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/**
 * The locale to start in: an explicit earlier choice wins over the browser's languages, which win
 * over English. Never throws — storage can be disabled, and a locale is not worth a blank page.
 */
export function detectLocale(
  navigatorLanguages: readonly string[] = [],
  store: LocaleStore | null = browserStore(),
): Locale {
  try {
    const saved = store?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // Storage present but refusing to read: fall through to the browser's languages.
  }
  for (const tag of navigatorLanguages) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}

export function persistLocale(locale: Locale, store: LocaleStore | null = browserStore()): void {
  try {
    store?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Browsers with disabled storage still switch locale for this page.
  }
}

/** Applies the locale to the document. The only place `lang` and `dir` are written at runtime. */
export function applyLocaleToDocument(locale: Locale): void {
  const root = document.documentElement;
  root.lang = locale;
  root.dir = DIRECTION[locale];
}
