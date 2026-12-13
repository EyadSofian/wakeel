import {
  Badge,
  EmptyState,
  PANES,
  paneStyle,
  ResizeHandle,
  SEGMENT_ITEM,
  Skeleton,
  Table,
  Td,
  THead,
  Th,
  Tr,
} from "@wakeel/ui";
import { useState } from "react";
import { AppShell } from "../shell/AppShell";
import { Page, PageHeader } from "../shell/PageHeader";
import { ProblemBanner } from "../shell/ProblemBanner";
import { usePane } from "../shell/use-pane";
import { AgentActions } from "./AgentLayout";
import { type AgentRun, useAgentRun, useAgentRuns } from "./api";
import { useAgentCrumbs } from "./Breadcrumb";
import { fmtMs } from "./run-timeline";
import { RunSummary, Timeline } from "./Timeline";

/**
 * Runs (ADR-079 §3): every turn the agent took, newest first, live and test alike, with what the
 * person wrote, how it ended, how long it took and what it cost in tokens. Opening one shows its
 * timeline and the conversation around it. "Problems" keeps only runs with a failure in them.
 */

const STATUS: Record<AgentRun["status"], { label: string; tone?: "success" | "warning" | "error" }> = {
  completed: { label: "Completed", tone: "success" },
  waiting_approval: { label: "Waiting for approval", tone: "warning" },
  stopped: { label: "Stopped", tone: "error" },
  failed: { label: "Failed", tone: "error" },
  running: { label: "Running" },
};

const when = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function RunsScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const [failedOnly, setFailedOnly] = useState(false);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const runs = useAgentRuns(workspaceId, botId, failedOnly);
  const list = runs.data ?? [];

  const crumbs = useAgentCrumbs(workspaceId, botId);
  return (
    <AppShell
      bar={false}
      workspaceId={workspaceId}
      botId={botId}
      active="Runs"
      inspector={
        open ? (
          <RunPanel workspaceId={workspaceId} botId={botId} turnId={open} onClose={() => setOpen(undefined)} />
        ) : undefined
      }
    >
      <Page crumbs={crumbs}>
        <PageHeader
          title="Conversations"
          description="Every message the agent answered, live and in tests, with its steps, time and tokens."
          actions={
            <>
              <fieldset className="wk-segments m-0" aria-label="Show">
                <button
                  type="button"
                  className={SEGMENT_ITEM}
                  aria-pressed={!failedOnly}
                  onClick={() => setFailedOnly(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  className={SEGMENT_ITEM}
                  aria-pressed={failedOnly}
                  onClick={() => setFailedOnly(true)}
                >
                  Problems
                </button>
              </fieldset>
              <AgentActions workspaceId={workspaceId} botId={botId} />
            </>
          }
        />
        {runs.error ? (
          <ProblemBanner error={runs.error} />
        ) : !runs.isPending && list.length === 0 ? (
          <div className="wk-dashboard-table">
            <EmptyState
              title={failedOnly ? "No problems" : "No conversations yet"}
              detail={
                failedOnly
                  ? "Runs with a failed step or error appear here."
                  : "Send a message in Test, or connect a channel: each answer appears here."
              }
            />
          </div>
        ) : (
          <div className="wk-dashboard-table">
            <Table label="Runs">
              <THead>
                <tr>
                  <Th>Message</Th>
                  <Th>Result</Th>
                  <Th>Time</Th>
                  <Th>Tokens</Th>
                  <Th>When</Th>
                </tr>
              </THead>
              <tbody>
                {runs.isPending
                  ? [0, 1, 2].map((i) => (
                      <Tr key={i} aria-hidden="true">
                        {[0, 1, 2, 3, 4].map((j) => (
                          <Td key={j}>
                            <Skeleton className="h-3 w-11" />
                          </Td>
                        ))}
                      </Tr>
                    ))
                  : list.map((r) => (
                      <Tr
                        key={r.turnId}
                        onClick={() => setOpen(r.turnId)}
                        className={`cursor-pointer ${open === r.turnId ? "bg-accent-subtle" : ""}`}
                      >
                        <Td>
                          <span className="flex min-w-0 flex-col">
                            <span dir="auto" className="truncate text-body text-primary">
                              {r.input || "(no text)"}
                            </span>
                            <span className="text-small text-tertiary">
                              {r.mode === "live" ? "Live" : "Test"} · {r.toolCalls} tool call
                              {r.toolCalls === 1 ? "" : "s"}
                              {r.errors ? ` · ${r.errors} problem${r.errors === 1 ? "" : "s"}` : ""}
                            </span>
                          </span>
                        </Td>
                        <Td>
                          <Badge {...(STATUS[r.status].tone ? { tone: STATUS[r.status].tone } : {})}>
                            {STATUS[r.status].label}
                          </Badge>
                        </Td>
                        <Td>
                          <span className="tabular-nums">{fmtMs(r.ms ?? undefined)}</span>
                        </Td>
                        <Td>
                          <span className="tabular-nums">
                            {r.tokens
                              ? `${r.tokens.input.toLocaleString("en")} / ${r.tokens.output.toLocaleString("en")}`
                              : "–"}
                          </span>
                        </Td>
                        <Td>{when.format(new Date(r.startedAt))}</Td>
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

function RunPanel({
  workspaceId,
  botId,
  turnId,
  onClose,
}: {
  workspaceId: string;
  botId: string;
  turnId: string;
  onClose: () => void;
}) {
  const run = useAgentRun(workspaceId, botId, turnId);
  const pane = usePane("runs.run", PANES.run);
  return (
    <aside
      id="runs-run"
      aria-label="Run"
      className="wk-pane-end flex flex-col border-s border-hairline bg-surface"
      style={paneStyle(pane.size, pane.spec)}
    >
      <ResizeHandle
        edge="inline-start"
        size={pane.size}
        spec={pane.spec}
        label="Resize the run"
        controls="runs-run"
        onResize={pane.resize}
        onCommit={pane.commit}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-6 py-4">
          <h2 className="text-body font-semibold text-primary">Run</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm px-3 py-2 text-small text-secondary hover:bg-subtle hover:text-primary"
          >
            Close
          </button>
        </div>
        <div className="flex flex-col gap-6 px-6 py-5">
          {run.error ? <ProblemBanner error={run.error} /> : null}
          {run.isPending ? (
            <Skeleton className="h-4 w-full" />
          ) : run.data ? (
            <>
              <RunSummary events={run.data.events} />
              <Timeline events={run.data.events} />
              <section className="flex flex-col gap-3">
                <h3 className="text-body font-semibold text-primary">Conversation</h3>
                <ol className="flex flex-col gap-3">
                  {run.data.messages.map((m) => (
                    <li
                      key={m.id}
                      dir="auto"
                      className={`max-w-full whitespace-pre-wrap rounded-md px-4 py-3 text-body ${m.direction === "in" ? "self-end bg-accent-subtle text-primary" : "self-start bg-subtle text-primary"} ${m.turnId === turnId ? "" : "opacity-60"}`}
                    >
                      {typeof m.payload["text"] === "string"
                        ? m.payload["text"]
                        : `[${String(m.payload["type"] ?? "message")}]`}
                    </li>
                  ))}
                </ol>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
