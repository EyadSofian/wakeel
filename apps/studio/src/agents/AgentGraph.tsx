import { type Icon, Plus, ShieldCheck } from "@phosphor-icons/react";
import type { AgentSpec } from "@wakeel/contracts";
import { CATEGORY_CLASSES, stagger } from "@wakeel/ui";
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge,
  Handle,
  type NodeProps,
  Position,
  ReactFlow,
  type Node as RFNode,
} from "@xyflow/react";
import { type CSSProperties, memo, useMemo, useRef } from "react";
import { partIcon } from "./agent-icons";
import { TONES } from "./appearance";
import { type GraphNode, type Selection, selectionId, specToGraph } from "./model";

/**
 * The agent as a graph (ADR-079 §3): drawn from the spec, never edited as a picture. The main agent
 * sits on top and its parts in a row under it, joined by elbow lines (owner's mockup, 2026-12-11).
 * A card shows its kind in its category colour, its name, two lines about it and chips: the model,
 * approval, what a specialist uses. Clicking one selects it for the inspector; in the test chat,
 * cards that are working light up.
 */

interface NodeData extends Record<string, unknown> {
  node: GraphNode;
  icon: Icon;
  /** Tile classes: the category's, or the agent's chosen colour on the main node. */
  tile: string;
  /** The model id, on the main agent's card. */
  model?: string;
  selected: boolean;
  /** Working right now (the test chat). */
  active: boolean;
  /** Worked in the last run (the test chat). */
  used: boolean;
  /** Place in the build sequence (ADR-086), or undefined when the card arrives without one. */
  order?: number;
}

type AgentRFNode = RFNode<NodeData, "agent">;

const AgentNode = memo(function AgentNode({ data }: NodeProps<AgentRFNode>) {
  const { node, icon: Glyph, tile, model, selected, active, used, order } = data;
  const c = CATEGORY_CLASSES[node.category];
  const main = node.selection.kind === "agent";
  return (
    <div
      className={[
        "wk-node",
        main ? "wk-node-main w-picker" : "w-node",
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
      <Handle id="in-left" type="target" position={Position.Left} className="wk-agent-handle" isConnectable={false} />
      <div className="flex items-center gap-4">
        <span className={`wk-node-tile ${tile}`} aria-hidden="true">
          <Glyph className={main ? "size-icon-lg" : "size-icon"} weight="duotone" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className={`text-micro font-medium ${main ? "text-accent-text" : c.icon}`}>{node.kindLabel}</span>
          <span dir="auto" className={`truncate ${main ? "text-title" : "text-body"} font-semibold text-primary`}>
            {node.title}
          </span>
        </div>
      </div>
      {node.detail ? (
        <p dir="auto" className="line-clamp-2 text-small text-secondary">
          {node.detail}
        </p>
      ) : null}
      {main || node.approval || node.uses.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {main && model ? <span className="wk-node-chip">{model}</span> : null}
          {node.approval ? (
            <span className="wk-node-approval" title="Asks a person before it runs">
              <ShieldCheck className="size-icon-sm" weight="fill" aria-hidden="true" />
              Approval
            </span>
          ) : null}
          {node.uses.map((u) => (
            <span key={u} className="wk-node-chip" title="Used by this specialist">
              {u}
            </span>
          ))}
        </div>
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

/** Cards after this many arrive with the last one (ADR-086 `build.maxItems`). */
const BUILD_MAX_ITEMS = stagger.build.maxItems;

interface AddData extends Record<string, unknown> {
  onAdd: () => void;
  /** Arrives after the cards (ADR-086). */
  order: number;
}

/** The dashed card at the end of the row: opens Add component. */
const AddNode = memo(function AddNode({ data }: NodeProps<RFNode<AddData, "add">>) {
  return (
    <button
      type="button"
      className="wk-node-add wk-build-in w-node"
      style={{ "--wk-order": data.order } as CSSProperties}
      onClick={data.onAdd}
    >
      <Plus className="size-icon-lg" weight="bold" aria-hidden="true" />
      Add component
    </button>
  );
});

const nodeTypes = { agent: AgentNode, add: AddNode };

export function AgentGraph({
  spec,
  selection,
  onSelect,
  active = new Set<string>(),
  used = new Set<string>(),
  label = "Agent graph",
  onAdd,
  minFitZoom = 0.3,
  cascade = false,
}: {
  /** The smallest zoom fitting may choose; Build keeps cards readable and lets people pan. */
  minFitZoom?: number;
  /** Cards present when the graph mounts arrive one after another (ADR-086). */
  cascade?: boolean;
  spec: AgentSpec;
  selection?: Selection;
  onSelect?: (s: Selection) => void;
  /** Shows the dashed Add card at the end of the row. */
  onAdd?: () => void;
  /** Node ids working right now. */
  active?: ReadonlySet<string>;
  /** Node ids that worked in the last run. */
  used?: ReadonlySet<string>;
  label?: string;
}) {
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
  const nodes = useMemo<RFNode[]>(
    () => [
      ...graph.nodes.map(
        (n, i): AgentRFNode => ({
          id: n.id,
          type: "agent",
          position: { x: n.x, y: n.y },
          data: {
            node: n,
            icon: partIcon(n.selection, spec),
            tile:
              n.selection.kind === "agent" && spec.appearance
                ? TONES[spec.appearance.color].tile
                : CATEGORY_CLASSES[n.category].tile,
            ...(n.selection.kind === "agent" ? { model: spec.model.id } : {}),
            selected: n.id === selectedId,
            active: lit.active.has(n.id),
            used: lit.used.has(n.id),
            ...(cascade ? { order: firstIds.current?.has(n.id) ? i : 0 } : {}),
          },
          draggable: false,
          connectable: false,
          selectable: Boolean(onSelect),
        }),
      ),
      ...(onAdd
        ? [
            {
              id: "add",
              type: "add",
              position: graph.add,
              data: { onAdd, order: Math.min(graph.nodes.length, BUILD_MAX_ITEMS - 1) },
              draggable: false,
              connectable: false,
              selectable: false,
            } satisfies RFNode<AddData, "add">,
          ]
        : []),
    ],
    [graph, spec, selectedId, lit, onSelect, onAdd, cascade],
  );
  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        sourceHandle: "out-bottom",
        targetHandle: "in-left",
        // Elbow lines from the agent down a trunk beside each column (owner's mockup).
        type: "smoothstep",
        pathOptions: { borderRadius: 12 },
        className: lit.active.has(e.to) || lit.used.has(e.to) ? "wk-agent-edge-used" : "wk-agent-edge",
        animated: lit.active.has(e.to),
      })),
    [graph, lit],
  );
  return (
    <figure className="wk-canvas wk-grid m-0 h-full w-full" aria-label={label}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        nodeOrigin={[0.5, 0]}
        fitView
        fitViewOptions={{ padding: 0.08, minZoom: minFitZoom, maxZoom: 1 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) =>
          node.type === "agent" ? onSelect?.((node.data as NodeData).node.selection) : undefined
        }
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
        <Controls showInteractive={false} position="top-left" className="wk-flow-controls" />
      </ReactFlow>
    </figure>
  );
}
