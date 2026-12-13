import type { ErrorCode } from "@wakeel/contracts/browser";
import type { Locale } from "@wakeel/web/i18n";
import { en, type MessageKey } from "./messages/en";

/**
 * The catalogues in memory. English ships with the app; Arabic is a separate chunk (`arabic.ts`),
 * fetched once, before the first Arabic render: at boot when the saved locale is Arabic, and when
 * a person switches to it. Until it arrives nothing switches, so no screen ever shows a half-
 * translated mix.
 */

export type Catalogue = Readonly<Record<MessageKey, string>>;
export type ErrorTexts = Readonly<Record<ErrorCode, { title: string; fix: string }>>;

const loaded: Partial<Record<Locale, Catalogue>> = { en };
let arabicErrors: ErrorTexts | undefined;
let arabic: Promise<void> | undefined;

/** Fetches a locale's catalogue if it is not in memory yet. Safe to call many times. */
export function loadCatalogue(locale: Locale): Promise<void> {
  if (locale === "en" || loaded[locale] !== undefined) return Promise.resolve();
  arabic ??= import("./arabic").then((module) => {
    loaded.ar = module.ar;
    arabicErrors = module.ERRORS_AR;
  });
  return arabic;
}

/** The catalogue for `locale`, or English while it is still loading. */
export function catalogueFor(locale: Locale): Catalogue {
  return loaded[locale] ?? en;
}

/** The api's error texts in Arabic, once the Arabic chunk is in memory. */
export function arabicErrorTexts(): ErrorTexts | undefined {
  return arabicErrors;
}

/** Tests put a catalogue in place without the dynamic import. */
export function primeCatalogue(locale: Locale, catalogue: Catalogue, errors?: ErrorTexts): void {
  loaded[locale] = catalogue;
  if (errors) arabicErrors = errors;
}
