import { interpolate, type MessageParams, useLocaleOf } from "@wakeel/web/i18n";
import { useCallback } from "react";
import type { MessageKey } from "./messages/en";
import { formatPlurals } from "./plural";

export type PageT<Key extends string> = (key: Key, params?: MessageParams) => string;

/**
 * `useT` for a page whose words load with its own chunk instead of with every visit (ADR-102 §2).
 * Pass both catalogues, imported by the page: `const useAgencyT = () => usePageCopy(agencyEn, agencyAr)`.
 */
export function usePageCopy<Key extends string>(
  en: Readonly<Record<Key, string>>,
  ar: Readonly<Record<Key, string>>,
): PageT<Key> {
  const { locale } = useLocaleOf<MessageKey>();
  const catalogue = locale === "ar" ? ar : en;
  return useCallback(
    (key, params) => interpolate(formatPlurals(catalogue[key], params, locale), params),
    [catalogue, locale],
  );
}
