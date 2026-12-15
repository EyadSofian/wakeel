import { type LocaleContextValue, useLocaleOf } from "@wakeel/web/i18n";
import { ar } from "./messages/ar";
import { en, type MessageKey } from "./messages/en";

/** The Back Office's catalogues on the shared locale machinery (ADR-066 WP3, ADR-102 §3). */
export * from "@wakeel/web/i18n";
export type { MessageKey } from "./messages/en";

/** What `LocaleProvider` is given at the root. */
export const CATALOGUES = { en, ar } as const;

export const useLocale = (): LocaleContextValue<MessageKey> => useLocaleOf<MessageKey>();

/** The common case: just the translate function. */
export const useT = (): LocaleContextValue<MessageKey>["t"] => useLocale().t;
