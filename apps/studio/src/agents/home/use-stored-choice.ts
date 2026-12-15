import { useMemo, useSyncExternalStore } from "react";

/** A remembered choice in localStorage, shared by every component that reads it. */
export function useStoredChoice<V extends string>(key: string, values: readonly V[], fallback: V): [V, (v: V) => void] {
  const listeners = useMemo(() => storedListeners(key), [key]);
  const value = useSyncExternalStore(
    (n) => {
      listeners.add(n);
      return () => listeners.delete(n);
    },
    () => {
      try {
        const v = localStorage.getItem(key);
        return values.find((x) => x === v) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  return [
    value,
    (v) => {
      try {
        localStorage.setItem(key, v);
      } catch {
        // The choice still applies for this page.
      }
      for (const n of listeners) n();
    },
  ];
}
const LISTENERS = new Map<string, Set<() => void>>();
function storedListeners(key: string): Set<() => void> {
  let set = LISTENERS.get(key);
  if (!set) {
    set = new Set();
    LISTENERS.set(key, set);
  }
  return set;
}
