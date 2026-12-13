/**
 * Workspace settings: members, API keys, models, sidebar (p33-3). Kept in its own file so screens translated in parallel do not collide in one
 * catalogue; `en.ts` and `ar.ts` spread these in. Arabic is Modern Standard Arabic.
 */
export const workspaceEn = {} as const;

export const workspaceAr: Record<keyof typeof workspaceEn, string> = {};
