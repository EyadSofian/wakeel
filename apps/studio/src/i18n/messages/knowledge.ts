/**
 * Knowledge sources, ingest and document access (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const knowledgeEn = {} as const;

export const knowledgeAr: Record<keyof typeof knowledgeEn, string> = {};
