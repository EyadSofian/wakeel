import { Link } from "@tanstack/react-router";
import { Skeleton } from "@wakeel/ui";
import { useWorkspace } from "../api/queries";
import { useAgent } from "./store";

/**
 * Workspace / agent / page, for the screens inside an agent (Knowledge, Tables, Connections). The
 * agent's name comes from its draft, which the agent page has already loaded.
 */
export function Breadcrumb({ workspaceId, page }: { workspaceId: string; page: string }) {
  const workspace = useWorkspace(workspaceId);
  const name = useAgent((s) => s.spec.name);
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-3 text-body">
      {workspace.data ? (
        <Link
          to="/w/$workspaceId"
          params={{ workspaceId }}
          className="truncate text-secondary hover:text-primary"
          dir="auto"
        >
          {workspace.data.name}
        </Link>
      ) : (
        <Skeleton className="h-4 w-11" />
      )}
      <span aria-hidden="true" className="text-tertiary">
        /
      </span>
      <span dir="auto" className="truncate text-secondary">
        {name}
      </span>
      <span aria-hidden="true" className="text-tertiary">
        /
      </span>
      <span className="truncate font-medium text-primary" aria-current="page">
        {page}
      </span>
    </nav>
  );
}
