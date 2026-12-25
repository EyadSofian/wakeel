import { ticketsAr } from "../../i18n/messages/ar/tickets";
import { type TicketsKey, ticketsEn } from "../../i18n/messages/tickets";
import { type PageT, usePageCopy } from "../../i18n/page-copy";

/** The tickets screens' own copy, loaded with them; `catalogue.test.ts` checks both languages. */
export const useTicketsT = (): PageT<TicketsKey> => usePageCopy(ticketsEn, ticketsAr);
