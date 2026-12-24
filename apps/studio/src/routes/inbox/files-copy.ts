import { interpolate, type MessageParams } from "@wakeel/web/i18n";
import { useCallback } from "react";
import { formatPlurals, useLocale } from "../../i18n";
import { inboxFilesAr } from "../../i18n/messages/ar/inbox-files";
import { inboxFilesEn } from "../../i18n/messages/inbox-files";

/** The words for files, templates and assigning, loaded with the inbox like the web chat's own copy. */
export type FilesKey = keyof typeof inboxFilesEn;

export function useFilesT(): (key: FilesKey, params?: MessageParams) => string {
  const { locale } = useLocale();
  return useCallback(
    (key, params) => {
      const catalogue: Readonly<Record<FilesKey, string>> = locale === "ar" ? inboxFilesAr : inboxFilesEn;
      return interpolate(formatPlurals(catalogue[key], params, locale), params);
    },
    [locale],
  );
}
