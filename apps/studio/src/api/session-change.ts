const listeners = new Set<() => void>();

/**
 * Runs `forget` whenever someone signs in or out in this tab. A store that holds what a member typed
 * registers itself here, so the sign-in code does not have to load that store with the first page.
 */
export const onSessionChange = (forget: () => void): void => void listeners.add(forget);

export const sessionChanged = (): void => {
  for (const forget of listeners) forget();
};
