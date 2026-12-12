import { Link } from "@tanstack/react-router";
import { Skeleton } from "@wakeel/ui";
import type { ReactNode } from "react";
import { useWorkspace } from "../api/queries";
import { useAgent } from "./store";

/**
 * Workspace / agent, the trail above the title on the screens inside an agent (Knowledge, Tables,
 * Integrations, Conversations; ADR-092 §2). The agent's name comes from its draft, which the agent
 * page has already loaded, and links back to Build.
 */
export function useAgentCrumbs(workspaceId: string, botId: string): ReactNode[] {
  const workspace = useWorkspace(workspaceId);
  const name = useAgent((s) => s.spec.name);
  return [
    workspace.data ? (
      <Link key="ws" to="/w/$workspaceId" params={{ workspaceId }} dir="auto">
        {workspace.data.name}
      </Link>
    ) : (
      <Skeleton key="ws" className="h-4 w-11" />
    ),
    <Link key="agent" to="/w/$workspaceId/b/$botId" params={{ workspaceId, botId }} dir="auto">
      {name}
    </Link>,
  ];
}
