import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import { applyLocaleToDocument, detectLocale, type Locale, persistLocale } from "./locales";

/** Values substituted into `{name}` placeholders. */
export type MessageParams = Readonly<Record<string, string | number>>;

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

/** Runs on a message before its placeholders are filled (the Studio's plural blocks, for example). */
export type MessageFormat = (message: string, params: MessageParams | undefined, locale: Locale) => string;

export interface LocaleContextValue<Key extends string = string> {
  locale: Locale;
  setLocale: (next: Locale) => void;
  /** Looks a message up in the active catalogue and fills its `{placeholders}`. */
  t: (key: Key, params?: MessageParams) => string;
  /** `Intl` formatters bound to the active locale. */
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (value: Date, options?: Intl.DateTimeFormatOptions) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

/**
 * The application-wide locale (ADR-066 WP3, ADR-102 §3). One provider at each app's root, above the
 * router, so the locale chosen on the sign-in screen is still the locale after signing in. Each app
 * passes its own catalogues and binds `useLocale` to its message keys.
 *
 * Deliberately dependency-free: catalogues are plain objects, plurals and dates go through `Intl`,
 * which every supported browser ships. An i18n library would add a runtime for interpolation we can
 * write in four lines.
 */
export function LocaleProvider<Key extends string>({
  catalogues,
  format,
  initial,
  children,
}: {
  catalogues: Readonly<Record<Locale, Readonly<Record<Key, string>>>>;
  format?: MessageFormat;
  initial?: Locale;
  children?: ReactNode;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? detectLocale(navigator.languages));

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    persistLocale(next);
    applyLocaleToDocument(next);
  }, []);

  const value = useMemo<LocaleContextValue>(() => {
    const catalogue: Readonly<Record<string, string>> = catalogues[locale];
    const prepare = format ?? ((message: string) => message);
    return {
      locale,
      setLocale,
      // An unknown key cannot happen in typed app code; showing the key beats showing nothing.
      t: (key, params) => interpolate(prepare(catalogue[key] ?? key, params, locale), params),
      formatNumber: (n, options) => new Intl.NumberFormat(locale, options).format(n),
      formatDate: (d, options) => new Intl.DateTimeFormat(locale, options).format(d),
    };
  }, [catalogues, format, locale, setLocale]);

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

/** The locale, typed by the calling app's message keys. Apps bind it once: `useLocaleOf<MessageKey>`. */
export function useLocaleOf<Key extends string>(): LocaleContextValue<Key> {
  const value = useContext(LocaleContext);
  if (value === null) throw new Error("useLocale must be used inside a LocaleProvider.");
  return value;
}
