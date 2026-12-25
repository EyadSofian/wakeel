import { agencyEn } from "../../i18n/messages/agency";
import { agencyAr } from "../../i18n/messages/ar/agency";
import { type PageT, usePageCopy } from "../../i18n/page-copy";

/** The agency page's own copy, loaded with the page; `catalogue.test.ts` checks both languages. */
export type AgencyKey = keyof typeof agencyEn;

export const useAgencyT = (): PageT<AgencyKey> => usePageCopy(agencyEn, agencyAr);
