import type { PaneSpec } from "./resize-model";

/**
 * The resizable panes of the agent page (ADR-101), in CSS pixels. Each starts at the size its token
 * gives (a test checks they agree with tokens.css), can be narrowed to a size that still reads and
 * widened to one that still leaves the canvas room. A pane that can fold is `collapsible`: dragging
 * it well below its minimum closes it, and the control that opened it opens it again.
 */
export const PANES = {
  /** Build: the Add component panel on the start side (`--size-resource-panel`). */
  components: { initial: 272, min: 240, max: 440, collapsible: true },
  /** Build: the Architect, which needs the inspector's width to read (`--size-inspector`). */
  architect: { initial: 360, min: 300, max: 560, collapsible: true },
  /** Build: the docked inspector on the end side (`--size-inspector-min` … `--size-inspector-max`). */
  inspector: { initial: 320, min: 280, max: 520 },
  /** Build: the test dock under the canvas, by its height (`--size-dock`). */
  dock: { initial: 256, min: 160, max: 560, collapsible: true },
  /** Build: the execution trace beside the dock's chat (`--size-resource-panel`). */
  trace: { initial: 272, min: 200, max: 440 },
  /** Test and Conversations: the run beside the chat or the list (`--size-inspector-max`). */
  run: { initial: 520, min: 320, max: 720 },
  /** Test: the graph above the run's timeline, by its height (`--size-picker-height`). */
  runGraph: { initial: 420, min: 200, max: 640 },
  /** Inbox and the other workspace apps (ADR-119): the views pane (`--size-pane-views`). */
  appViews: { initial: 220, min: 180, max: 320, collapsible: true },
  /** The record list beside the open record (`--size-pane-list`). */
  appList: { initial: 320, min: 280, max: 520 },
  /** The contact or record details on the end side (`--size-pane-context`). */
  appContext: { initial: 320, min: 280, max: 480, collapsible: true },
} as const satisfies Record<string, PaneSpec>;

export type PaneName = keyof typeof PANES;
