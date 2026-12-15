import { useEffect } from "react";

/**
 * Runs `callback` once, in the browser's idle time, while `enabled` (ADR-102 §2). Both apps use it
 * to fetch their other screens' code after the first one is on screen, so navigation never waits
 * on the network. Falls back to a zero-delay timeout where `requestIdleCallback` is missing.
 */
export function useIdleCallback(callback: (() => void) | undefined, enabled = true): void {
  useEffect(() => {
    if (callback === undefined || !enabled) return;
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 1));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => callback());
    return () => cancel(id);
  }, [callback, enabled]);
}
