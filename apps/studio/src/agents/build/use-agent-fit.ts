// How Build fits the agent into its canvas, and refits when the room changes.
import { useReactFlow, useStore } from "@xyflow/react";
import { type RefObject, useCallback, useRef } from "react";

/**
 * Build shows the cards at full size (ADR-089, owner's review 2026-12-12): fitting never zooms out
 * past 90 %. What does not fit is reached by panning, and the main agent stays in view at the top.
 */
export const MIN_FIT_ZOOM = 0.9;
/**
 * Room around the cards. The minimap sits in the top end corner, beside the main agent, where no
 * card ever is when the graph opens.
 */
export const FIT_ROOM = { top: 32, side: 24, bottom: 32 } as const;

/**
 * The cards' measured sizes as one string, or null until every card has been measured. Build's
 * nodes are controlled, so `useNodesInitialized` (worked out when the nodes prop changes, before
 * measuring) stays false; this reads the sizes ReactFlow keeps. A card can be measured again (its
 * font arriving changes its height), and the string changes with it, so Build fits again.
 */
export function useCardSizes(): string | null {
  return useStore((s) => {
    if (s.nodeLookup.size === 0) return null;
    const sizes: string[] = [];
    for (const [id, node] of s.nodeLookup) {
      if (!node.measured.width || !node.measured.height) return null;
      sizes.push(`${id}:${node.measured.width}x${node.measured.height}`);
    }
    return sizes.sort().join(",");
  });
}

/**
 * Fits the agent into the canvas at 90–100 %. If it is taller or wider than that, it is centred
 * across and pinned to the top, so the main agent is the first thing seen.
 */
export function useAgentFit(canvas: RefObject<HTMLDivElement | null>, ready: boolean) {
  const flow = useReactFlow();
  // Where the last fit left the view, so a resize can tell whether the person has moved it since.
  const last = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const fit = useCallback(() => {
    const box = canvas.current?.getBoundingClientRect();
    const nodes = flow.getNodes();
    // Bounds of cards not measured yet are guesses; BuildScreen fits again once they are.
    if (!ready || !box || box.width === 0 || nodes.length === 0) return;
    const bounds = flow.getNodesBounds(nodes);
    const roomW = box.width - FIT_ROOM.side * 2;
    const roomH = box.height - FIT_ROOM.top - FIT_ROOM.bottom;
    const zoom = Math.min(1, Math.max(MIN_FIT_ZOOM, Math.min(roomW / bounds.width, roomH / bounds.height)));
    // Whole pixels: a fractional offset draws the cards and their lines a sub-pixel apart from one
    // fit to the next, so the same agent in the same box always lands in the same place.
    const x = Math.round(box.width / 2 - (bounds.x + bounds.width / 2) * zoom);
    const spare = roomH - bounds.height * zoom;
    const y = Math.round(FIT_ROOM.top + Math.max(0, spare / 2) - bounds.y * zoom);
    last.current = { x, y, zoom };
    void flow.setViewport({ x, y, zoom });
  }, [canvas, flow, ready]);
  /**
   * ADR-101: the canvas changed width (the column folding, a pane dragged). Fit again so the agent
   * stays centred, unless the person has panned or zoomed since the last fit: their view is kept.
   */
  const refit = useCallback(() => {
    const view = flow.getViewport();
    const prev = last.current;
    const untouched =
      prev === null ||
      (Math.abs(view.x - prev.x) < 1 && Math.abs(view.y - prev.y) < 1 && Math.abs(view.zoom - prev.zoom) < 0.001);
    if (untouched) fit();
  }, [flow, fit]);
  return { fit, refit };
}
