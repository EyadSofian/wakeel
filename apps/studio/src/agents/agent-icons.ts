import type { AgentSpec, ToolKind } from "@wakeel/contracts/browser";
import {
  BookOpenText,
  Bot,
  Code,
  Globe,
  Handshake,
  Headset,
  ImagePlus,
  type LucideIcon,
  Plug,
  ScanText,
  Table,
  Workflow,
} from "lucide-react";
import { ICONS } from "./appearance";
import type { Selection } from "./model";

/** One icon per kind of agent part (ADR-080), shared by the outline, the graph and the inspector. */
export const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  connector: Plug,
  ai_task: ScanText,
  image: ImagePlus,
  http: Globe,
  table: Table,
  code: Code,
  mcp: Plug,
  handoff: Headset,
  crm: Handshake,
};

export function partIcon(selection: Selection, spec: AgentSpec): LucideIcon {
  switch (selection.kind) {
    case "agent":
      return spec.appearance ? ICONS[spec.appearance.icon].icon : Bot;
    case "subagent":
      return Workflow;
    case "knowledge":
      return BookOpenText;
    case "tool": {
      const tool = spec.tools.find((t) => t.name === selection.name);
      return tool ? TOOL_ICONS[tool.kind] : Globe;
    }
  }
}
