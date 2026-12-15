import { useRail as useStoredRail } from "@wakeel/ui";

/**
 * The Studio's column (ADR-101): the person's own choice is remembered for every page
 * (`wakeel-studio-sidebar`, ADR-086), and the agent's workbench folds it on its own, so two
 * sidebars are never open at once. The fold and visit rules live in `@wakeel/ui` (ADR-102 §3);
 * the Studio adds only which pages are the workbench.
 */

/** Build (`/w/…/b/…`) and Test (`/w/…/b/…/test`): the agent pages with panels of their own. */
export function isWorkbench(path: string): boolean {
  return /\/w\/[^/]+\/b\/[^/]+(\/test)?\/?$/.test(path);
}

/** The column's state on `path`, and its toggle. Shared by every column on the page. */
export function useRail(path: string): [boolean, () => void] {
  return useStoredRail("wakeel-studio-sidebar", isWorkbench(path));
}
