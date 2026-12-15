import { type LocaleContextValue as SharedLocaleContextValue, useLocaleOf } from "@wakeel/web/i18n";
import type { MessageKey } from "./messages/en";

/** The Studio's catalogues on the shared locale machinery (ADR-066 WP3, ADR-102 §3). */
export * from "@wakeel/web/i18n";
export { loadCatalogue } from "./catalogues";
export type { MessageKey } from "./messages/en";
export { formatPlurals } from "./plural";
export { errorText, localiseProblem, type ProblemText } from "./problems";
export { StudioLocaleProvider } from "./StudioLocaleProvider";
export { useProblemText } from "./use-problem";

/** The locale context bound to the Studio's message keys; it takes precedence over the shared, untyped one. */
export type LocaleContextValue = SharedLocaleContextValue<MessageKey>;

export const useLocale = (): LocaleContextValue => useLocaleOf<MessageKey>();

/** The common case: just the translate function. */
export const useT = (): LocaleContextValue["t"] => useLocale().t;
