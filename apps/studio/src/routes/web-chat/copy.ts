import { webChatAr } from "../../i18n/messages/ar/web-chat";
import { webChatEn } from "../../i18n/messages/web-chat";
import { type PageT, usePageCopy } from "../../i18n/page-copy";

/** The Web chat page's own copy (ADR-124 §3), loaded with the page; `copy.test.ts` checks both languages. */
export type WebChatKey = keyof typeof webChatEn;

export const useWebChatT = (): PageT<WebChatKey> => usePageCopy(webChatEn, webChatAr);
