/**
 * Connections list and detail (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const connectionsEn = {} as const;

export const connectionsAr: Record<keyof typeof connectionsEn, string> = {};
