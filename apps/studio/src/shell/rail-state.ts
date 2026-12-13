import { useEffect, useSyncExternalStore } from "react";

/**
 * Whether the app column shows icons only (ADR-101).
 *
 * The person's own choice is remembered for every page (`wakeel-studio-sidebar`, ADR-086). The
 * agent's workbench (Build and Test, which have panels of their own beside the canvas) folds the
 * column on its own, so two sidebars are never open at once. Unfolding it there (the mark, on hover
 * or focus) lasts for that visit only: leaving the workbench returns the column to the person's own
 * choice, which the workbench never writes.
 */

/** Build (`/w/…/b/…`) and Test (`/w/…/b/…/test`): the agent pages with panels of their own. */
export function isWorkbench(path: string): boolean {
  return /\/w\/[^/]+\/b\/[^/]+(\/test)?\/?$/.test(path);
}

export interface RailState {
  /** The person's own choice, kept in storage. */
  preference: boolean;
  /** Set on the workbench when the person folds or unfolds the column there; null otherwise. */
  visit: boolean | null;
}

/** What the column shows: on the workbench, folded unless unfolded during this visit. */
export function railCollapsed(state: RailState, workbench: boolean): boolean {
  return workbench ? (state.visit ?? true) : state.preference;
}

/**
 * The toggle. On the workbench it changes this visit only; elsewhere it changes the person's choice.
 */
export function toggleRail(state: RailState, workbench: boolean): RailState {
  if (workbench) return { ...state, visit: !railCollapsed(state, workbench) };
  return { ...state, preference: !state.preference };
}

/** Entering or leaving the workbench starts a new visit: whatever was unfolded there is forgotten. */
export function crossWorkbench(state: RailState): RailState {
  return state.visit === null ? state : { ...state, visit: null };
}

const STORAGE_KEY = "wakeel-studio-sidebar";
const listeners = new Set<() => void>();
let visit: boolean | null = null;
let lastWorkbench: boolean | null = null;

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

function writePreference(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, collapsed ? "collapsed" : "expanded");
  } catch {
    // Without storage the choice lasts for this page only.
  }
}

function notify(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The column's state on `path`, and its toggle. Shared by every column on the page. */
export function useRail(path: string): [boolean, () => void] {
  const workbench = isWorkbench(path);
  const preference = useSyncExternalStore(subscribe, readPreference, () => false);
  const currentVisit = useSyncExternalStore(
    subscribe,
    () => visit,
    () => null,
  );
  // A new visit begins when the page crosses into or out of the workbench. Kept at module level so a
  // column that remounts (Build's full screen hides it) does not start one.
  useEffect(() => {
    if (lastWorkbench !== null && lastWorkbench !== workbench) {
      const next = crossWorkbench({ preference: readPreference(), visit });
      if (next.visit !== visit) {
        visit = next.visit;
        notify();
      }
    }
    lastWorkbench = workbench;
  }, [workbench]);
  const state: RailState = { preference, visit: currentVisit };
  const toggle = () => {
    const next = toggleRail(state, workbench);
    if (next.preference !== preference) writePreference(next.preference);
    visit = next.visit;
    notify();
  };
  return [railCollapsed(state, workbench), toggle];
}
