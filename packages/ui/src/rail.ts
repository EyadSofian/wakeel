import { useEffect, useSyncExternalStore } from "react";

/**
 * Whether an app's column shows icons only (ADR-101, ADR-102 §3), for both web apps.
 *
 * The person's own choice is remembered in storage, per app. A page may fold the column on its own
 * (`autoFold`: the Studio's agent workbench, which has panels of its own). Unfolding it there lasts
 * for that visit only: leaving such a page returns the column to the person's own choice, which an
 * automatic fold never writes.
 */

export interface RailState {
  /** The person's own choice, kept in storage. */
  preference: boolean;
  /** Set on an auto-folding page when the person folds or unfolds the column there; null otherwise. */
  visit: boolean | null;
}

/** What the column shows: on an auto-folding page, folded unless unfolded during this visit. */
export function railCollapsed(state: RailState, autoFold: boolean): boolean {
  return autoFold ? (state.visit ?? true) : state.preference;
}

/** The toggle. On an auto-folding page it changes this visit only; elsewhere, the person's choice. */
export function toggleRail(state: RailState, autoFold: boolean): RailState {
  if (autoFold) return { ...state, visit: !railCollapsed(state, autoFold) };
  return { ...state, preference: !state.preference };
}

/** Entering or leaving an auto-folding page starts a new visit: whatever was unfolded is forgotten. */
export function crossAutoFold(state: RailState): RailState {
  return state.visit === null ? state : { ...state, visit: null };
}

/** One store per storage key: every column of an app reads the same one. */
interface RailStore {
  listeners: Set<() => void>;
  visit: boolean | null;
  lastAutoFold: boolean | null;
}

const stores = new Map<string, RailStore>();

function storeFor(storageKey: string): RailStore {
  let store = stores.get(storageKey);
  if (store === undefined) {
    store = { listeners: new Set(), visit: null, lastAutoFold: null };
    stores.set(storageKey, store);
  }
  return store;
}

function readPreference(storageKey: string): boolean {
  try {
    return localStorage.getItem(storageKey) === "collapsed";
  } catch {
    return false;
  }
}

function writePreference(storageKey: string, collapsed: boolean): void {
  try {
    localStorage.setItem(storageKey, collapsed ? "collapsed" : "expanded");
  } catch {
    // Without storage the choice lasts for this page only.
  }
}

function notify(store: RailStore): void {
  for (const listener of store.listeners) listener();
}

/**
 * The column kept under `storageKey` (one key per app), and its toggle: `[collapsed, toggle]`.
 * `autoFold` is true on a page that folds the column on its own.
 */
export function useRail(storageKey: string, autoFold = false): [boolean, () => void] {
  const store = storeFor(storageKey);
  const subscribe = (listener: () => void) => {
    store.listeners.add(listener);
    return () => store.listeners.delete(listener);
  };
  const preference = useSyncExternalStore(
    subscribe,
    () => readPreference(storageKey),
    () => false,
  );
  const currentVisit = useSyncExternalStore(
    subscribe,
    () => store.visit,
    () => null,
  );
  // A new visit begins when the page crosses into or out of an auto-folding page. Kept in the store
  // rather than in state so a column that remounts (Build's full screen hides it) does not start one.
  useEffect(() => {
    if (store.lastAutoFold !== null && store.lastAutoFold !== autoFold) {
      const next = crossAutoFold({ preference: readPreference(storageKey), visit: store.visit });
      if (next.visit !== store.visit) {
        store.visit = next.visit;
        notify(store);
      }
    }
    store.lastAutoFold = autoFold;
  }, [store, storageKey, autoFold]);
  const state: RailState = { preference, visit: currentVisit };
  const toggle = () => {
    const next = toggleRail(state, autoFold);
    if (next.preference !== preference) writePreference(storageKey, next.preference);
    store.visit = next.visit;
    notify(store);
  };
  return [railCollapsed(state, autoFold), toggle];
}
