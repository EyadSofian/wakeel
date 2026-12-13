import type { AgentSpec } from "@wakeel/contracts/browser";
import { CATEGORY_CLASSES, stagger } from "@wakeel/ui";
import {
  Background,
  BackgroundVariant,
  type Edge,
  Handle,
  MiniMap,
  type NodeProps,
  Position,
  ReactFlow,
  type Node as RFNode,
} from "@xyflow/react";
import { Ellipsis, type LucideIcon, Pencil, Play, ShieldCheck, Trash2 } from "lucide-react";
import { type CSSProperties, memo, type ReactNode, useMemo, useRef } from "react";
import { useT } from "../i18n";
import { Menu, MenuItem } from "../shell/Menu";
import { partIcon } from "./agent-icons";
import { TONES } from "./appearance";
import { rowLayout } from "./build-model";
import { type GraphNode, type Selection, selectionId, specToGraph } from "./model";

/**
 * The agent as a graph (ADR-079 §3, ADR-089): drawn from the spec, never edited as a picture. The
 * main agent sits on top and its parts in a row under it, joined by orthogonal lines from one
 * trunk. A card is the reference's compact card: a tinted tile, the name, what kind of part it is,
 * and a ⋯ menu; the main agent also has a run button that opens the test chat. Clicking a card
 * selects it for the inspector; in the test chat, cards that are working light up.
 */

interface NodeData extends Record<string, unknown> {
  node: GraphNode;
  icon: LucideIcon;
  /** Tile classes: the category's, or the agent's chosen colour on the main node. */
  tile: string;
  selected: boolean;
  /** Working right now (the test chat). */
  active: boolean;
  /** Worked in the last run (the test chat). */
  used: boolean;
  /** Place in the build sequence (ADR-086), or undefined when the card arrives without one. */
  order?: number;
  onSelect?: (s: Selection) => void;
  onRemove?: (s: Selection) => void;
  onRun?: () => void;
}

type AgentRFNode = RFNode<NodeData, "agent">;

/** Cards after this many arrive with the last one (ADR-086 `build.maxItems`). */
const BUILD_MAX_ITEMS = stagger.build.maxItems;

const AgentNode = memo(function AgentNode({ data }: NodeProps<AgentRFNode>) {
  const { node, icon: Glyph, tile, selected, active, used, order, onSelect, onRemove, onRun } = data;
  const t = useT();
  const c = CATEGORY_CLASSES[node.category];
  const main = node.selection.kind === "agent";
  const actions = Boolean(onSelect || onRemove || onRun);
  return (
    <div
      className={[
        "wk-node wk-node--compact w-node-compact",
        main ? "wk-node--lead" : "",
        selected ? "wk-node-selected" : used || active ? c.border : "",
        // ADR-082: the light travels around what is working right now.
        active ? "wk-processing wk-glow" : "",
        order === undefined ? "" : "wk-build-in",
      ].join(" ")}
      // The place in the sequence, not a timing: the stylesheet turns it into a delay (ADR-086).
      style={
        order === undefined ? undefined : ({ "--wk-order": Math.min(order, BUILD_MAX_ITEMS - 1) } as CSSProperties)
      }
    >
      <Handle id="in-top" type="target" position={Position.Top} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-left" type="target" position={Position.Left} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-right" type="target" position={Position.Right} className="wk-agent-handle" isConnectable={false} />
      <span className={`wk-node-tile ${tile}`} aria-hidden="true">
        <Glyph className="size-icon-lg" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate text-title font-semibold text-primary">
          {node.title}
        </span>
        <span className="flex items-center gap-2 truncate text-small text-secondary">
          {node.approval ? (
            <ShieldCheck className="size-icon-sm shrink-0 text-cat-human" aria-label={t("inspector.graph.approval")} />
          ) : null}
          <span className="truncate">{t(node.kindLabelKey)}</span>
        </span>
      </span>
      {actions ? (
        // Clicks here are the menu's, not the card's, and never pan the canvas.
        // biome-ignore lint/a11y/noStaticElementInteractions: stops the card's own click; the buttons inside are the controls.
        // biome-ignore lint/a11y/useKeyWithClickEvents: as above.
        <span
          className={`nodrag nopan wk-node-actions ${main ? "" : "wk-node-actions--hover"}`}
          onClick={(e) => e.stopPropagation()}
        >
          {main && onRun ? (
            <button type="button" className="wk-node-action" onClick={onRun} aria-label={t("inspector.graph.test")}>
              <Play className="size-icon-sm" aria-hidden="true" />
            </button>
          ) : null}
          <Menu
            label={t("inspector.actionsFor", { name: node.title })}
            align="end"
            triggerClassName="wk-node-action"
            trigger={<Ellipsis className="size-icon" aria-hidden="true" />}
          >
            {(close) => (
              <>
                <MenuItem
                  icon={<Pencil />}
                  onSelect={() => {
                    close();
                    onSelect?.(node.selection);
                  }}
                >
                  {t("inspector.graph.edit")}
                </MenuItem>
                {!main && onRemove ? (
                  <MenuItem
                    icon={<Trash2 />}
                    tone="danger"
                    onSelect={() => {
                      close();
                      onRemove(node.selection);
                    }}
                  >
                    {t("inspector.remove")}
                  </MenuItem>
                ) : null}
              </>
            )}
          </Menu>
        </span>
      ) : null}
      <Handle
        id="out-bottom"
        type="source"
        position={Position.Bottom}
        className="wk-agent-handle"
        isConnectable={false}
      />
    </div>
  );
});

const nodeTypes = { agent: AgentNode };

export function AgentGraph({
  spec,
  selection,
  onSelect,
  onRemove,
  onRun,
  active = new Set<string>(),
  used = new Set<string>(),
  label,
  minFitZoom = 0.3,
  cascade = false,
  minimap = false,
  pan = true,
  perRow = 3,
  fitsItself = true,
  children,
}: {
  /**
   * The graph fits itself to its box when it opens. Build passes false: it fits the agent with its
   * own rule (use-agent-fit.ts), and two fits racing left the view wherever the last one landed.
   */
  fitsItself?: boolean;
  /** Cards in a row under the agent (ADR-089); Build passes what its width holds at full size. */
  perRow?: number;
  spec: AgentSpec;
  selection?: Selection;
  onSelect?: (s: Selection) => void;
  /** Shows Remove in a part's ⋯ menu. */
  onRemove?: (s: Selection) => void;
  /** Shows the run button on the main agent's card. */
  onRun?: () => void;
  /** Node ids working right now. */
  active?: ReadonlySet<string>;
  /** Node ids that worked in the last run. */
  used?: ReadonlySet<string>;
  label?: string;
  /** The smallest zoom fitting may choose; Build keeps cards readable and lets people pan. */
  minFitZoom?: number;
  /** Cards present when the graph mounts arrive one after another (ADR-086). */
  cascade?: boolean;
  /** The overview in the bottom end corner (ADR-089). */
  minimap?: boolean;
  /** Dragging the background pans; off, only the middle button pans (the select tool, ADR-089). */
  pan?: boolean;
  /** Overlays drawn inside the canvas, such as Build's tool strip. */
  children?: ReactNode;
}) {
  const t = useT();
  const graph = useMemo(() => specToGraph(spec), [spec]);
  const selectedId = selection ? selectionId(selection) : undefined;
  /*
   * Callers often pass a new Set on every render (the test chat re-renders as events arrive). New
   * node objects make React Flow measure them again and keep them hidden until it has, so a screen
   * that re-renders steadily could show an empty graph. Key on what the sets contain instead.
   */
  const activeKey = [...active].sort().join("|");
  const usedKey = [...used].sort().join("|");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the keys stand for the sets' contents.
  const lit = useMemo(() => ({ active: new Set(active), used: new Set(used) }), [activeKey, usedKey]);
  // The cards present at mount play the sequence; one added later arrives on its own, first in line.
  const firstIds = useRef<ReadonlySet<string> | null>(null);
  if (firstIds.current === null) firstIds.current = new Set(graph.nodes.map((n) => n.id));
  const nodes = useMemo<AgentRFNode[]>(() => {
    const layout = rowLayout(graph.nodes.length - 1, perRow);
    return graph.nodes.map((n, i) => ({
      id: n.id,
      type: "agent",
      position: i === 0 ? layout.main : (layout.parts[i - 1] ?? layout.main),
      data: {
        node: n,
        icon: partIcon(n.selection, spec),
        tile:
          n.selection.kind === "agent" && spec.appearance
            ? TONES[spec.appearance.color].tile
            : CATEGORY_CLASSES[n.category].tile,
        selected: n.id === selectedId,
        active: lit.active.has(n.id),
        used: lit.used.has(n.id),
        ...(cascade ? { order: firstIds.current?.has(n.id) ? i : 0 } : {}),
        ...(onSelect ? { onSelect } : {}),
        ...(onRemove ? { onRemove } : {}),
        ...(onRun ? { onRun } : {}),
      },
      // The graph is controlled, so measured sizes never reach these objects; the minimap needs a
      // size to draw a card, and this is the compact card's (--size-node-compact by one tile row).
      initialWidth: 236,
      initialHeight: 70,
      draggable: false,
      connectable: false,
      selectable: Boolean(onSelect),
    }));
  }, [graph, spec, selectedId, lit, onSelect, onRemove, onRun, cascade, perRow]);
  // Cards in the first row take their line from the top; lower rows from the side that faces the
  // trunk, so the line runs down the trunk and never through a card above (review, 2026-12-12).
  const targetHandle = useMemo(() => {
    const at = new Map(nodes.map((n) => [n.id, n.position]));
    const firstRow = Math.min(...nodes.slice(1).map((n) => n.position.y));
    return (id: string) => {
      const p = at.get(id);
      if (!p || p.y === firstRow || p.x === 0) return "in-top";
      return p.x < 0 ? "in-right" : "in-left";
    };
  }, [nodes]);
  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        sourceHandle: "out-bottom",
        targetHandle: targetHandle(e.to),
        // Orthogonal lines from one trunk under the agent (ADR-089 reference).
        type: "smoothstep",
        pathOptions: { borderRadius: 8 },
        className: lit.active.has(e.to) || lit.used.has(e.to) ? "wk-agent-edge-used" : "wk-agent-edge",
        animated: lit.active.has(e.to),
      })),
    [graph, lit, targetHandle],
  );
  return (
    <figure className="wk-canvas wk-grid m-0 h-full w-full" aria-label={label ?? t("inspector.graph.label")}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodeOrigin={[0.5, 0]}
        fitView={fitsItself}
        // With the minimap, leave its height free under the cards so it never covers one.
        fitViewOptions={{
          padding: minimap ? { top: "32px", bottom: "120px", x: "72px" } : 0.12,
          minZoom: minFitZoom,
          maxZoom: 1,
        }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        panOnDrag={pan ? true : [1]}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelect?.((node.data as NodeData).node.selection)}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1.2} />
        {minimap ? (
          <MiniMap
            className="wk-minimap"
            position="top-right"
            pannable
            zoomable
            ariaLabel={t("inspector.graph.overview")}
            nodeBorderRadius={6}
            nodeColor="var(--accent-subtle)"
            nodeStrokeColor="var(--accent-border)"
            nodeStrokeWidth={2}
            maskColor="color-mix(in srgb, var(--bg-muted) 55%, transparent)"
          />
        ) : null}
        {children}
      </ReactFlow>
    </figure>
  );
}
