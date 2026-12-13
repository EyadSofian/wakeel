/**
 * Agent layout, Build, Test, Runs and the run timeline (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const buildEn = {} as const;

export const buildAr: Record<keyof typeof buildEn, string> = {};
