/**
 * The arithmetic behind a resizable pane (ADR-101): pure, so it is tested without a browser.
 *
 * A pane has one handle on one of its edges. Sizes are CSS pixels. Directions are logical: a handle
 * on the pane's inline-end edge grows the pane when it moves towards the inline end, which is right
 * in a left-to-right page and left in a right-to-left one, so dragging mirrors with the page.
 */

/** Which edge of the pane the handle sits on. */
export type PaneEdge = "inline-start" | "inline-end" | "block-start" | "block-end";

export interface PaneSpec {
  /** The size the pane starts at and returns to on a double-click or Enter. */
  initial: number;
  min: number;
  max: number;
  /** Dragging well below the minimum folds the pane away (the app decides what folding means). */
  collapsible?: boolean;
}

/** How far one arrow key moves a handle, and how far with Shift. */
export const KEY_STEP = 16;
export const KEY_STEP_LARGE = 64;

/**
 * How far below the minimum the pointer must go before a collapsible pane folds: half the minimum,
 * so a pane never folds by a twitch at its smallest size.
 */
export function collapseThreshold(spec: PaneSpec): number {
  return spec.min / 2;
}

export function clampSize(size: number, spec: Pick<PaneSpec, "min" | "max">): number {
  if (!Number.isFinite(size)) return spec.min;
  return Math.round(Math.min(spec.max, Math.max(spec.min, size)));
}

/** Whether the handle runs top to bottom (it changes a width) or side to side (a height). */
export function isWidthEdge(edge: PaneEdge): boolean {
  return edge === "inline-start" || edge === "inline-end";
}

/**
 * How much the pane grows when the pointer moves by (dx, dy) screen pixels. A width handle on the
 * inline-end edge grows towards the inline end; one on the inline-start edge grows the other way.
 * In a right-to-left page the inline end is on the left, so the sign flips.
 */
export function growth(edge: PaneEdge, dx: number, dy: number, rtl: boolean): number {
  switch (edge) {
    case "inline-end":
      return rtl ? -dx : dx;
    case "inline-start":
      return rtl ? dx : -dx;
    case "block-end":
      return dy;
    case "block-start":
      return -dy;
  }
}

/** What a drag that started at `start` and has moved by (dx, dy) does to the pane. */
export function dragTo(
  start: number,
  move: { dx: number; dy: number },
  edge: PaneEdge,
  rtl: boolean,
  spec: PaneSpec,
): { size: number; collapse: boolean } {
  const raw = start + growth(edge, move.dx, move.dy, rtl);
  const collapse = spec.collapsible === true && raw < spec.min - collapseThreshold(spec);
  return { size: clampSize(raw, spec), collapse };
}

/**
 * What a key does on a focused handle, or null when the key is not the handle's. The arrows move
 * the handle the way they point on screen (so they mirror with the page like the pointer does);
 * Home and End go to the smallest and largest size; Enter returns to the starting size.
 */
export function keyTo(
  size: number,
  key: string,
  shift: boolean,
  edge: PaneEdge,
  rtl: boolean,
  spec: PaneSpec,
): number | null {
  const step = shift ? KEY_STEP_LARGE : KEY_STEP;
  const width = isWidthEdge(edge);
  const move: Record<string, { dx: number; dy: number } | undefined> = width
    ? { ArrowLeft: { dx: -step, dy: 0 }, ArrowRight: { dx: step, dy: 0 } }
    : { ArrowUp: { dx: 0, dy: -step }, ArrowDown: { dx: 0, dy: step } };
  const m = move[key];
  if (m) return clampSize(size + growth(edge, m.dx, m.dy, rtl), spec);
  if (key === "Home") return spec.min;
  if (key === "End") return spec.max;
  if (key === "Enter") return clampSize(spec.initial, spec);
  return null;
}

/**
 * A size read back from storage: a number inside the pane's bounds, or the starting size when the
 * stored value is missing, corrupt or from an older pane with other bounds.
 */
export function readSize(raw: string | null | undefined, spec: PaneSpec): number {
  if (raw === null || raw === undefined || raw.trim() === "") return clampSize(spec.initial, spec);
  const n = Number(raw);
  if (!Number.isFinite(n)) return clampSize(spec.initial, spec);
  return clampSize(n, spec);
}

/** The storage key of one pane for one person: sizes are theirs, not the browser's. */
export function paneKey(pane: string, person?: string): string {
  return person ? `wakeel-pane:${person}:${pane}` : `wakeel-pane:${pane}`;
}
