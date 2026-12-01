/**
 * Two locales (owner review 2026-12-01): English at `/`, Arabic at `/ar/`, right to left. Pages read
 * the locale from context; content modules export one value per locale with the same shape.
 */
import { createContext, type ReactNode, useContext } from "react";

export type Locale = "en" | "ar";
export const LOCALES: readonly Locale[] = ["en", "ar"];

const LocaleContext = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** One value per locale. */
export type ByLocale<T> = Record<Locale, T>;

export function useT<T>(dict: ByLocale<T>): T {
  return dict[useLocale()];
}

/** A site path in a locale: "/pricing/" → "/ar/pricing/". External and mail links pass through. */
export function localePath(locale: Locale, path: string): string {
  if (!path.startsWith("/") || locale === "en") return path;
  return path === "/" ? "/ar/" : `/ar${path}`;
}

export function useHref(): (path: string) => string {
  const locale = useLocale();
  return (path) => localePath(locale, path);
}

/** The same page in the other locale. */
export function alternatePath(path: string): string {
  if (path === "/ar/" || path === "/ar") return "/";
  if (path.startsWith("/ar/")) return path.slice(3);
  return localePath("ar", path);
}

export function localeOf(path: string): Locale {
  return path === "/ar/" || path.startsWith("/ar/") ? "ar" : "en";
}

export const dirOf = (locale: Locale) => (locale === "ar" ? "rtl" : "ltr");
