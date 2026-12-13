/**
 * Tables list, grid, filter and editor (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const tablesEn = {} as const;

export const tablesAr: Record<keyof typeof tablesEn, string> = {};
