import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { catalogueFor, loadCatalogue } from "./catalogues";
import { applyLocaleToDocument, detectLocale, type Locale, persistLocale } from "./locales";
import type { MessageKey } from "./messages/en";
import { formatPlurals } from "./plural";

/**
 * The application-wide locale (ADR-066 WP3). One provider at the root, above the router, so the
 * locale chosen on the sign-in screen is still the locale after signing in.
 *
 * Deliberately dependency-free: catalogues are plain objects, plurals and dates go through `Intl`,
 * which every supported browser ships. An i18n library would add a runtime for interpolation we can
 * write in four lines, and the auth route's bundle is a release gate.
 */

/** Values substituted into `{name}` placeholders. */
export type MessageParams = Readonly<Record<string, string | number>>;

export interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  /**
   * Looks a message up in the active catalogue, picks its plural forms (`{n, plural, …}`, see
   * plural.ts) and fills its `{placeholders}`.
   */
  t: (key: MessageKey, params?: MessageParams) => string;
  /** `Intl` formatters bound to the active locale. */
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: Date, options?: Intl.DateTimeFormatOptions) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Fills `{name}` placeholders. An absent parameter leaves the placeholder in place: visible in
 * review, rather than an empty gap that reads as finished copy.
 */
export function interpolate(template: string, params?: MessageParams): string {
  if (params === undefined) return template;
  return template.replace(PLACEHOLDER, (whole, name: string) => {
    const value = params[name];
    return value === undefined ? whole : String(value);
  });
}

export function LocaleProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? detectLocale(navigator.languages));

  // The new language's catalogue is fetched first (Arabic is its own chunk), then the switch happens
  // in one render, so a screen is never half one language and half the other.
  const setLocale = useCallback((next: Locale) => {
    void loadCatalogue(next).then(() => {
      setLocaleState(next);
      persistLocale(next);
      applyLocaleToDocument(next);
    });
  }, []);

  const value = useMemo<LocaleContextValue>(() => {
    const catalogue = catalogueFor(locale);
    return {
      locale,
      setLocale,
      t: (key, params) => interpolate(formatPlurals(catalogue[key], params, locale), params),
      formatNumber: (n, options) => new Intl.NumberFormat(locale, options).format(n),
      formatDate: (d, options) => new Intl.DateTimeFormat(locale, options).format(d),
    };
  }, [locale, setLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);
  if (value === null) throw new Error("useLocale must be used inside a LocaleProvider.");
  return value;
}

/** The common case: just the translate function. */
export function useT(): LocaleContextValue["t"] {
  return useLocale().t;
}
