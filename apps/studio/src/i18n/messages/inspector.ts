/**
 * Agent → Build → Inspector and the canvas parts around it (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const inspectorEn = {} as const;

export const inspectorAr: Record<keyof typeof inspectorEn, string> = {};
