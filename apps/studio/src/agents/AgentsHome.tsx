import { Link } from "@tanstack/react-router";
import { Badge, buttonClasses, EmptyState, Skeleton, Table, Td, THead, Th, Tr, WakeelkIcon } from "@wakeel/ui";
import { useWorkspace } from "../api/queries";
import { WorkspaceOverview } from "../routes/workspace/WorkspaceOverview";
import { AppShell } from "../shell/AppShell";
import { Page, PageHeader } from "../shell/PageHeader";
import { ProblemBanner } from "../shell/ProblemBanner";
import { WorkspaceSwitcher } from "../shell/WorkspaceSwitcher";
import { useAgents } from "./api";

/**
 * Workspace home (ADR-079 §3): the workspace's agents, each opening on Build. New agent starts the
 * describe-and-drop flow.
 */

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
function ago(iso: string, now = Date.now()): string {
  const minutes = Math.round((Date.parse(iso) - now) / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return relative.format(hours, "hour");
  return relative.format(Math.round(hours / 24), "day");
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function AgentsHome({ workspaceId }: { workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);
  const agents = useAgents(workspaceId);
  const canCreate = workspace.data?.permissions.includes("bot.create") ?? false;
  const error = workspace.error ?? agents.error;
  const loading = workspace.isPending || agents.isPending;
  const list = agents.data ?? [];
  const live = list.filter((a) => a.publishedVersionId !== null).length;

  return (
    <AppShell title={<WorkspaceSwitcher workspaceId={workspaceId} />} workspaceId={workspaceId} active="Home">
      <Page>
        <WorkspaceOverview
          name={workspace.data?.name}
          loading={loading}
          counts={loading || error ? undefined : { total: list.length, live, draft: list.length - live }}
        />
        <PageHeader
          title="Agents"
          description={
            loading || list.length === 0
              ? "Describe an agent, give it your documents and test it in minutes."
              : `${plural(list.length, "agent", "agents")} · ${live} live`
          }
          actions={
            canCreate ? (
              <Link to="/w/$workspaceId/new-agent" params={{ workspaceId }} className={buttonClasses("primary")}>
                <WakeelkIcon name="plus" className="size-icon" />
                New agent
              </Link>
            ) : null
          }
        />
        {error ? (
          <ProblemBanner error={error} />
        ) : !loading && list.length === 0 ? (
          <div className="wk-dashboard-table">
            <EmptyState
              title="No agents yet"
              detail={
                canCreate
                  ? "Use New agent: describe what it should do, drop in your files, and it is ready to test."
                  : "Agents built in this workspace appear here."
              }
            />
          </div>
        ) : (
          <div className="wk-dashboard-table">
            <Table label="Agents">
              <THead>
                <tr>
                  <Th>Agent</Th>
                  <Th>Status</Th>
                  <Th>Uses</Th>
                  <Th>Model</Th>
                  <Th>Updated</Th>
                </tr>
              </THead>
              <tbody key={loading ? "loading" : "ready"} className="wk-content-reveal">
                {loading
                  ? [0, 1, 2].map((i) => (
                      <Tr key={i} aria-hidden="true">
                        {[0, 1, 2, 3, 4].map((j) => (
                          <Td key={j}>
                            <Skeleton className="h-3 w-11" />
                          </Td>
                        ))}
                      </Tr>
                    ))
                  : list.map((a) => (
                      <Tr key={a.botId}>
                        <Td>
                          <Link
                            to="/w/$workspaceId/b/$botId"
                            params={{ workspaceId, botId: a.botId }}
                            className="wk-agent-link flex min-w-0 items-center gap-5"
                          >
                            <span className="wk-agent-avatar">
                              <WakeelkIcon name="agent" className="size-icon" />
                            </span>
                            <span className="flex min-w-0 flex-col">
                              <span dir="auto" className="truncate text-body font-medium text-primary">
                                {a.name}
                              </span>
                              {a.summary ? (
                                <span dir="auto" className="truncate text-small text-tertiary">
                                  {a.summary}
                                </span>
                              ) : null}
                            </span>
                          </Link>
                        </Td>
                        <Td>{a.publishedVersionId ? <Badge tone="success">Live</Badge> : <Badge>Draft</Badge>}</Td>
                        <Td>
                          <span className="text-small text-secondary">
                            {[
                              a.knowledge ? plural(a.knowledge, "knowledge base", "knowledge bases") : "",
                              a.tools ? plural(a.tools, "tool", "tools") : "",
                              a.subagents ? plural(a.subagents, "specialist", "specialists") : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "Instructions only"}
                          </span>
                        </Td>
                        <Td>
                          <span className="text-small text-secondary">{a.model}</span>
                        </Td>
                        <Td>{ago(a.updatedAt)}</Td>
                      </Tr>
                    ))}
              </tbody>
            </Table>
          </div>
        )}
      </Page>
    </AppShell>
  );
}
