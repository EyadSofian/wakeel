import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { dragTo, isWidthEdge, keyTo, type PaneEdge, type PaneSpec, readSize } from "./resize-model";

export type { PaneEdge, PaneSpec } from "./resize-model";
export { clampSize, dragTo, growth, KEY_STEP, KEY_STEP_LARGE, keyTo, paneKey, readSize } from "./resize-model";

/**
 * A pane's size, kept under `storageKey` (ADR-101). The size changes live while a handle moves and
 * is written to storage only when the movement ends (`commit`), so a drag is not hundreds of writes.
 * Without storage the size lasts for this page only.
 */
export function usePaneSize(
  storageKey: string,
  spec: PaneSpec,
): { size: number; resize: (size: number) => void; commit: (size: number) => void } {
  const read = useCallback(() => {
    try {
      return readSize(localStorage.getItem(storageKey), spec);
    } catch {
      return readSize(null, spec);
    }
  }, [storageKey, spec]);
  const [size, setSize] = useState(read);
  // A new key (the person loaded, another pane) reads its own size.
  useEffect(() => setSize(read()), [read]);
  const commit = useCallback(
    (next: number) => {
      setSize(next);
      try {
        localStorage.setItem(storageKey, String(next));
      } catch {
        // Without storage the size lasts for this page only.
      }
    },
    [storageKey],
  );
  return { size, resize: setSize, commit };
}

/**
 * The pane's size and its smallest size as custom properties its stylesheet reads (`--wk-pane-size`,
 * `--wk-pane-min`). The size is the one value the person sets with the pointer, so it cannot be a
 * token; colour and spacing stay in CSS. The minimum lets a narrow window shrink the pane back
 * towards it before the canvas loses its room.
 */
export function paneStyle(size: number, spec: Pick<PaneSpec, "min">): CSSProperties {
  return { "--wk-pane-size": `${size}px`, "--wk-pane-min": `${spec.min}px` } as CSSProperties;
}

/**
 * A drag handle on one edge of a pane (ADR-101): a thin line that turns to the accent on hover,
 * focus and drag. It is a WAI-ARIA window splitter: focusable, the arrow keys move it (Shift for a
 * bigger step), Home and End go to the smallest and largest size, Enter and a double-click return
 * to the starting size. In a right-to-left page it mirrors, for the pointer and the arrows alike.
 *
 * Put it inside the pane, which must be positioned. A collapsible pane dragged well below its
 * minimum is marked `data-collapsing` while the pointer is there, and folds (`onCollapse`) when it
 * is let go.
 */
export function ResizeHandle({
  edge,
  size,
  spec,
  label,
  controls,
  onResize,
  onCommit,
  onCollapse,
}: {
  edge: PaneEdge;
  size: number;
  spec: PaneSpec;
  /** What the handle resizes, for example "Resize the inspector". */
  label: string;
  /** The id of the pane it resizes. */
  controls?: string;
  /** Every movement, while it happens. */
  onResize: (size: number) => void;
  /** Where the movement ended: the size to keep. */
  onCommit: (size: number) => void;
  onCollapse?: () => void;
}) {
  const handle = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; start: number; rtl: boolean; size: number; collapse: boolean } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const width = isWidthEdge(edge);
  const rtl = () => (handle.current ? getComputedStyle(handle.current).direction === "rtl" : false);
  const mark = (collapsing: boolean) => handle.current?.parentElement?.toggleAttribute("data-collapsing", collapsing);
  const end = () => {
    document.documentElement.removeAttribute("data-resizing");
    setDragging(false);
    mark(false);
  };
  // A handle removed mid-drag (its pane folded) leaves no cursor or selection lock behind.
  useEffect(() => () => document.documentElement.removeAttribute("data-resizing"), []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: size, rtl: rtl(), size, collapse: false };
    document.documentElement.setAttribute("data-resizing", width ? "width" : "height");
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = dragTo(d.start, { dx: e.clientX - d.x, dy: e.clientY - d.y }, edge, d.rtl, spec);
    d.size = next.size;
    d.collapse = next.collapse && onCollapse !== undefined;
    mark(d.collapse);
    onResize(next.size);
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    end();
    if (d.collapse && onCollapse) {
      // The pane folds at the size it had before the drag, so it opens again as it was.
      onResize(d.start);
      onCollapse();
    } else onCommit(d.size);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = keyTo(size, e.key, e.shiftKey, edge, rtl(), spec);
    if (next === null) return;
    e.preventDefault();
    onResize(next);
    onCommit(next);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable window splitter, which <hr> cannot be
    <div
      ref={handle}
      role="separator"
      tabIndex={0}
      aria-orientation={width ? "vertical" : "horizontal"}
      aria-valuenow={size}
      aria-valuemin={spec.min}
      aria-valuemax={spec.max}
      aria-label={label}
      aria-controls={controls}
      title={label}
      className="wk-resize"
      data-edge={edge}
      data-dragging={dragging ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={() => {
        if (drag.current) {
          drag.current = null;
          end();
        }
      }}
      onDoubleClick={() => {
        const initial = keyTo(size, "Enter", false, edge, false, spec) ?? spec.initial;
        onResize(initial);
        onCommit(initial);
      }}
      onKeyDown={onKeyDown}
    />
  );
}
