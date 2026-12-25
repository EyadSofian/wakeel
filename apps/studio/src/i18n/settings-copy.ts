import { settingsAr } from "./messages/ar/settings";
import { type SettingsKey, settingsEn } from "./messages/settings";
import { type PageT, usePageCopy } from "./page-copy";

/** The settings pages' own copy, loaded with them; `catalogue.test.ts` checks both languages. */
export const useSettingsT = (): PageT<SettingsKey> => usePageCopy(settingsEn, settingsAr);
