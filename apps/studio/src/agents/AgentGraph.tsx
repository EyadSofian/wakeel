import type { AgentSpec, ToolKind } from "@wakeel/contracts";
import { CATEGORY_CLASSES, IconTile } from "@wakeel/ui";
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
import { BookOpen, Bot, Code, Globe, Headset, type LucideIcon, Network, Plug, ShieldCheck, Table2 } from "lucide-react";
import { memo, useMemo } from "react";
import { type GraphNode, type Selection, selectionId, specToGraph } from "./model";

/**
 * The agent as a graph (ADR-079 §3): drawn from the spec, never edited as a picture. A node is the
 * agent, a specialist, a tool or a knowledge base, coloured by what it is; clicking one selects it
 * for the inspector. In the test chat, nodes that are working light up.
 */

const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  http: Globe,
  table: Table2,
  code: Code,
  mcp: Plug,
  handoff: Headset,
};

function iconFor(n: GraphNode, spec: AgentSpec): LucideIcon {
  if (n.selection.kind === "agent") return Bot;
  if (n.selection.kind === "subagent") return Network;
  if (n.selection.kind === "knowledge") return BookOpen;
  const name = n.selection.name;
  const tool = spec.tools.find((t) => t.name === name);
  return tool ? TOOL_ICONS[tool.kind] : Globe;
}

interface NodeData extends Record<string, unknown> {
  node: GraphNode;
  icon: LucideIcon;
  selected: boolean;
  /** Working right now (the test chat). */
  active: boolean;
  /** Worked in the last run (the test chat). */
  used: boolean;
}

type AgentRFNode = RFNode<NodeData, "agent">;

const AgentNode = memo(function AgentNode({ data }: NodeProps<AgentRFNode>) {
  const { node, icon, selected, active, used } = data;
  const c = CATEGORY_CLASSES[node.category];
  const main = node.selection.kind === "agent";
  return (
    <div
      className={[
        "wk-agent-node relative flex flex-col gap-3 rounded-md border bg-surface px-5 py-4 text-start",
        main ? "w-picker" : "w-node",
        selected ? "border-accent" : used || active ? c.border : "border-hairline",
        active ? "wk-agent-node-active" : "",
      ].join(" ")}
    >
      <Handle id="in-top" type="target" position={Position.Top} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-left" type="target" position={Position.Left} className="wk-agent-handle" isConnectable={false} />
      <Handle id="in-right" type="target" position={Position.Right} className="wk-agent-handle" isConnectable={false} />
      <div className="flex items-center gap-4">
        <IconTile category={node.category} icon={icon} size={main ? "lg" : "md"} />
        <div className="flex min-w-0 flex-col">
          <span className={`text-micro ${c.icon}`}>{node.kindLabel}</span>
          <span dir="auto" className={`truncate ${main ? "text-title" : "text-body font-medium"} text-primary`}>
            {node.title}
          </span>
        </div>
        {node.approval ? (
          <span
            className="ms-auto inline-flex shrink-0 items-center gap-2 text-micro text-cat-human"
            title="Asks a person before it runs"
          >
            <ShieldCheck className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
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
  const nodes = useMemo<AgentRFNode[]>(
    () =>
      graph.nodes.map((n) => ({
        id: n.id,
        type: "agent",
        position: { x: n.x, y: n.y },
        data: {
          node: n,
          icon: iconFor(n, spec),
          selected: n.id === selectedId,
          active: active.has(n.id),
          used: used.has(n.id),
        },
        draggable: false,
        connectable: false,
        selectable: Boolean(onSelect),
      })),
    [graph, spec, selectedId, active, used, onSelect],
  );
  const at = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);
  const edges = useMemo<Edge[]>(
    () =>
      graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        ...sides(at.get(e.from), at.get(e.to)),
        className: active.has(e.to) || used.has(e.to) ? "wk-agent-edge-used" : "wk-agent-edge",
        animated: active.has(e.to),
      })),
    [graph, at, active, used],
  );
  return (
    <figure className="wk-canvas wk-grid m-0 h-full w-full" aria-label={label}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.08, maxZoom: 1.25 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelect?.((node.data as NodeData).node.selection)}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </figure>
  );
}
