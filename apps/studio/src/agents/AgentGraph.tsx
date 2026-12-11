import { type Icon, ShieldCheck } from "@phosphor-icons/react";
import type { AgentSpec } from "@wakeel/contracts";
import { CATEGORY_CLASSES } from "@wakeel/ui";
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
import { memo, useMemo } from "react";
import { partIcon } from "./agent-icons";
import { TONES } from "./appearance";
import { type GraphNode, type Selection, selectionId, specToGraph } from "./model";

/**
 * The agent as a graph (ADR-079 §3): drawn from the spec, never edited as a picture. A node is the
 * agent, a specialist, a tool or a knowledge base, coloured by what it is; clicking one selects it
 * for the inspector. In the test chat, nodes that are working light up.
 */

interface NodeData extends Record<string, unknown> {
  node: GraphNode;
  icon: Icon;
  /** Tile classes: the category's, or the agent's chosen colour on the main node. */
  tile: string;
  selected: boolean;
  /** Working right now (the test chat). */
  active: boolean;
  /** Worked in the last run (the test chat). */
  used: boolean;
}

type AgentRFNode = RFNode<NodeData, "agent">;

const AgentNode = memo(function AgentNode({ data }: NodeProps<AgentRFNode>) {
  const { node, icon: Glyph, tile, selected, active, used } = data;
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
      ].join(" ")}
    >
      <Handle id="in-top" type="target" position={Position.Top} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-left" type="target" position={Position.Left} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-right" type="target" position={Position.Right} className="wk-agent-handle" isConnectable={false} />
      <div className="flex items-center gap-4">
        <span className={`wk-node-tile ${tile}`} aria-hidden="true">
          <Glyph className={main ? "size-icon-lg" : "size-icon"} weight="duotone" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-micro font-medium text-tertiary">{node.kindLabel}</span>
          <span dir="auto" className={`truncate ${main ? "text-title" : "text-body"} font-semibold text-primary`}>
            {node.title}
          </span>
        </div>
        {node.approval ? (
          <span className="wk-node-approval" title="Asks a person before it runs">
            <ShieldCheck className="size-icon-sm" weight="fill" aria-hidden="true" />
            Approval
          </span>
        ) : null}
      </div>
      {node.detail ? (
        <p dir="auto" className="line-clamp-2 text-small text-secondary">
          {node.detail}
        </p>
      ) : null}
      <Handle
        id="out-bottom"
        type="source"
        position={Position.Bottom}
        className="wk-agent-handle"
        isConnectable={false}
      />
      <Handle id="out-left" type="source" position={Position.Left} className="wk-agent-handle" isConnectable={false} />
      <Handle
        id="out-right"
        type="source"
        position={Position.Right}
        className="wk-agent-handle"
        isConnectable={false}
      />
    </div>
  );
});

const nodeTypes = { agent: AgentNode };

/** The sides an edge leaves and enters by: the one facing the other node, so no edge loops around a node. */
function sides(from: GraphNode | undefined, to: GraphNode | undefined): { sourceHandle: string; targetHandle: string } {
  if (!from || !to) return { sourceHandle: "out-bottom", targetHandle: "in-top" };
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dy > Math.abs(dx) * 0.6) return { sourceHandle: "out-bottom", targetHandle: "in-top" };
  return dx < 0
    ? { sourceHandle: "out-left", targetHandle: "in-right" }
    : { sourceHandle: "out-right", targetHandle: "in-left" };
}

export function AgentGraph({
  spec,
  selection,
  onSelect,
  active = new Set<string>(),
  used = new Set<string>(),
  label = "Agent graph",
}: {
  spec: AgentSpec;
  selection?: Selection;
  onSelect?: (s: Selection) => void;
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
  const nodes = useMemo<AgentRFNode[]>(
    () =>
      graph.nodes.map((n) => ({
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
          selected: n.id === selectedId,
          active: lit.active.has(n.id),
          used: lit.used.has(n.id),
        },
        draggable: false,
        connectable: false,
        selectable: Boolean(onSelect),
      })),
    [graph, spec, selectedId, lit, onSelect],
  );
  const at = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        ...sides(at.get(e.from), at.get(e.to)),
        className: lit.active.has(e.to) || lit.used.has(e.to) ? "wk-agent-edge-used" : "wk-agent-edge",
        animated: lit.active.has(e.to),
      })),
    [graph, at, lit],
  );
  return (
    <figure className="wk-canvas wk-grid m-0 h-full w-full" aria-label={label}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.12, maxZoom: 1.1 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelect?.((node.data as NodeData).node.selection)}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} />
        <Controls showInteractive={false} position="top-left" className="wk-flow-controls" />
      </ReactFlow>
    </figure>
  );
}
