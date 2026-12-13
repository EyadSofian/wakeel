import { Link } from "@tanstack/react-router";
import { Badge, EmptyState, SEGMENT_ITEM, SegmentedActions, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useState } from "react";
import { type MessageKey, useT } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { Page, PageHeader } from "../shell/PageHeader";
import { ProblemBanner } from "../shell/ProblemBanner";
import { SidePanel } from "../shell/SidePanel";
import { AgentActions } from "./AgentLayout";
import { type AgentRun, useAgentRun, useAgentRuns } from "./api";
import { useAgentCrumbs } from "./Breadcrumb";
import { ConversationList, ConversationPanel } from "./ConversationsView";
import { fmtMs } from "./run-timeline";
import { RunSummary, Timeline } from "./Timeline";

/*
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

type Panel = { kind: "conversation"; id: string } | { kind: "run"; turnId: string; from?: string };

/**
 * Agent → Conversations (ADR-099 §5): two views of the same traffic. Conversations lists live
 * threads with their transcripts; Runs lists every answer, live and test, with its timeline. A
 * transcript's "Open run" moves the panel to that answer's run and back.
 */
export function RunsScreen({
  workspaceId,
  botId,
  view,
}: {
  workspaceId: string;
  botId: string;
  view: "conversations" | "runs";
}) {
  const t = useT();
  const [panel, setPanel] = useState<Panel | undefined>(undefined);
  const crumbs = useAgentCrumbs(workspaceId, botId);
  const close = () => setPanel(undefined);
  const viewLink = (to: "conversations" | "runs", key: MessageKey) => (
    <Link
      to="/w/$workspaceId/b/$botId/runs"
      params={{ workspaceId, botId }}
      search={{ view: to }}
      className={SEGMENT_ITEM}
      aria-current={view === to ? "page" : undefined}
      onClick={close}
    >
      {t(key)}
    </Link>
  );
  return (
    <AppShell
      bar={false}
      workspaceId={workspaceId}
      botId={botId}
      inspector={
        panel?.kind === "conversation" ? (
          <ConversationPanel
            key={panel.id}
            workspaceId={workspaceId}
            botId={botId}
            conversationId={panel.id}
            onClose={close}
            onOpenRun={(turnId) => setPanel({ kind: "run", turnId, from: panel.id })}
          />
        ) : panel?.kind === "run" ? (
          <RunPanel
            workspaceId={workspaceId}
            botId={botId}
            turnId={panel.turnId}
            onClose={close}
            {...(panel.from ? { onBack: () => panel.from && setPanel({ kind: "conversation", id: panel.from }) } : {})}
          />
        ) : undefined
      }
    >
      <Page crumbs={crumbs}>
        <PageHeader
          title={t("conversations.title")}
          description={t("conversations.description")}
          actions={
            <>
              <SegmentedActions label={t("conversations.view")}>
                {viewLink("conversations", "conversations.view.threads")}
                {viewLink("runs", "conversations.view.runs")}
              </SegmentedActions>
              <AgentActions workspaceId={workspaceId} botId={botId} />
            </>
          }
        />
        {view === "runs" ? (
          <RunList
            workspaceId={workspaceId}
            botId={botId}
            open={panel?.kind === "run" ? panel.turnId : undefined}
            onOpen={(turnId) => setPanel({ kind: "run", turnId })}
          />
        ) : (
          <ConversationList
            workspaceId={workspaceId}
            botId={botId}
            open={panel?.kind === "conversation" ? panel.id : panel?.kind === "run" ? panel.from : undefined}
            onOpen={(id) => setPanel({ kind: "conversation", id })}
          />
        )}
      </Page>
    </AppShell>
  );
}

/** Every answer the agent gave, live and test, newest first; "Problems" keeps the failed ones. */
function RunList({
  workspaceId,
  botId,
  open,
  onOpen,
}: {
  workspaceId: string;
  botId: string;
  open: string | undefined;
  onOpen: (turnId: string) => void;
}) {
  const [failedOnly, setFailedOnly] = useState(false);
  const runs = useAgentRuns(workspaceId, botId, failedOnly);
  const list = runs.data ?? [];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <fieldset className="wk-segments m-0" aria-label="Show">
          <button
            type="button"
            className={SEGMENT_ITEM}
            aria-pressed={!failedOnly}
            onClick={() => setFailedOnly(false)}
          >
            All
          </button>
          <button type="button" className={SEGMENT_ITEM} aria-pressed={failedOnly} onClick={() => setFailedOnly(true)}>
            Problems
          </button>
        </fieldset>
      </div>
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
          <Table label="Runs" fixed={open !== undefined}>
            <THead>
              <tr>
                <Th>Message</Th>
                <Th>Result</Th>
                {/* With a run open, its panel shows time and tokens, so the list keeps the columns that fit. */}
                {open ? null : <Th>Time</Th>}
                {open ? null : <Th>Tokens</Th>}
                {open ? null : <Th>When</Th>}
              </tr>
            </THead>
            <tbody>
              {runs.isPending
                ? [0, 1, 2].map((i) => (
                    <Tr key={i} aria-hidden="true">
                      {[0, 1].map((j) => (
                        <Td key={j}>
                          <Skeleton className="h-3 w-11" />
                        </Td>
                      ))}
                    </Tr>
                  ))
                : list.map((r) => (
                    <Tr
                      key={r.turnId}
                      onClick={() => onOpen(r.turnId)}
                      className={`cursor-pointer ${open === r.turnId ? "bg-accent-subtle" : ""}`}
                    >
                      <Td>
                        <span className="flex min-w-0 flex-col">
                          <span dir="auto" className="truncate text-body text-primary">
                            {r.input || "(no text)"}
                          </span>
                          <span className="truncate text-small text-tertiary">
                            {r.mode === "live" ? "Live" : "Test"} · {r.toolCalls} tool call
                            {r.toolCalls === 1 ? "" : "s"}
                            {r.errors ? ` · ${r.errors} problem${r.errors === 1 ? "" : "s"}` : ""}
                            {open ? ` · ${when.format(new Date(r.startedAt))}` : ""}
                          </span>
                        </span>
                      </Td>
                      <Td>
                        <Badge {...(STATUS[r.status].tone ? { tone: STATUS[r.status].tone } : {})}>
                          {STATUS[r.status].label}
                        </Badge>
                      </Td>
                      {open ? null : (
                        <Td>
                          <span className="tabular-nums">{fmtMs(r.ms ?? undefined)}</span>
                        </Td>
                      )}
                      {open ? null : (
                        <Td>
                          <span className="tabular-nums">
                            {r.tokens
                              ? `${r.tokens.input.toLocaleString("en")} / ${r.tokens.output.toLocaleString("en")}`
                              : "–"}
                          </span>
                        </Td>
                      )}
                      {open ? null : <Td>{when.format(new Date(r.startedAt))}</Td>}
                    </Tr>
                  ))}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

function RunPanel({
  workspaceId,
  botId,
  turnId,
  onClose,
  onBack,
}: {
  workspaceId: string;
  botId: string;
  turnId: string;
  onClose: () => void;
  /** Back to the transcript the run was opened from. */
  onBack?: () => void;
}) {
  const t = useT();
  const run = useAgentRun(workspaceId, botId, turnId);
  return (
    <SidePanel
      pane="runs-run"
      resizeLabel={t("conversations.resizeRun")}
      label={t("conversations.run")}
      title={t("conversations.run")}
      closeLabel={t("conversations.close")}
      onClose={onClose}
      actions={
        onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="rounded-sm px-3 py-2 text-small text-secondary hover:bg-subtle hover:text-primary"
          >
            {t("conversations.backToConversation")}
          </button>
        ) : undefined
      }
    >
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
    </SidePanel>
  );
}
