import { tablesAr } from "../../i18n/messages/ar/tables";
import { tablesEn } from "../../i18n/messages/tables";
import { type PageT, usePageCopy } from "../../i18n/page-copy";

/** The Tables page's own copy, loaded with the page; `catalogue.test.ts` checks both languages. */
export type TablesKey = keyof typeof tablesEn;

export const useTablesT = (): PageT<TablesKey> => usePageCopy(tablesEn, tablesAr);
