import { interpolate, type MessageParams } from "@wakeel/web/i18n";
import { useCallback } from "react";
import { formatPlurals, useLocale } from "../../i18n";
import { webChatAr } from "../../i18n/messages/ar/web-chat";
import { webChatEn } from "../../i18n/messages/web-chat";

/**
 * The Web chat page's own copy (ADR-124 §3), in both languages, loaded with the page's chunk rather
 * than with every Studio visit: the screen's words would otherwise push the first load past the
 * ADR-102 §2 budget. Same plural blocks and placeholders as `useT`; `copy.test.ts` holds Arabic to
 * the same rules as the main catalogue.
 */
export type WebChatKey = keyof typeof webChatEn;

export function useWebChatT(): (key: WebChatKey, params?: MessageParams) => string {
  const { locale } = useLocale();
  return useCallback(
    (key, params) => {
      const catalogue: Readonly<Record<WebChatKey, string>> = locale === "ar" ? webChatAr : webChatEn;
      return interpolate(formatPlurals(catalogue[key], params, locale), params);
    },
    [locale],
  );
}
