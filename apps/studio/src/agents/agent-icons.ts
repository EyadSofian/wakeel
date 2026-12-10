import {
  BookOpenText,
  Code,
  Globe,
  Headset,
  type Icon,
  Plug,
  Robot,
  Table,
  TreeStructure,
} from "@phosphor-icons/react";
import type { AgentSpec, ToolKind } from "@wakeel/contracts";
import type { Selection } from "./model";

/** One icon per kind of agent part (ADR-080), shared by the outline, the graph and the inspector. */
export const TOOL_ICONS: Record<ToolKind, Icon> = {
  http: Globe,
  table: Table,
  code: Code,
  mcp: Plug,
  handoff: Headset,
};

export function partIcon(selection: Selection, spec: AgentSpec): Icon {
  switch (selection.kind) {
    case "agent":
      return Robot;
    case "subagent":
      return TreeStructure;
    case "knowledge":
      return BookOpenText;
    case "tool": {
      const tool = spec.tools.find((t) => t.name === selection.name);
      return tool ? TOOL_ICONS[tool.kind] : Globe;
    }
  }
}
