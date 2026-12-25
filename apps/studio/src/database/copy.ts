import { databaseAr } from "../i18n/messages/ar/database";
import { type DatabaseKey, databaseEn } from "../i18n/messages/database";
import { type PageT, usePageCopy } from "../i18n/page-copy";

/** The database screens' own copy, loaded with them; `catalogue.test.ts` checks both languages. */
export const useDatabaseT = (): PageT<DatabaseKey> => usePageCopy(databaseEn, databaseAr);
