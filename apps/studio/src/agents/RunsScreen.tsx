import { Link } from "@tanstack/react-router";
import { Badge, EmptyState, SEGMENT_ITEM, SegmentedActions, Skeleton, Table, Td, THead, Th, Tr } from "@wakeel/ui";
import { useMemo, useState } from "react";
import { type MessageKey, useLocale, useT } from "../i18n";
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

const STATUS: Record<AgentRun["status"], { label: MessageKey; tone?: "success" | "warning" | "error" }> = {
  completed: { label: "build.runStatus.completed", tone: "success" },
  waiting_approval: { label: "build.runStatus.waiting_approval", tone: "warning" },
  stopped: { label: "build.runStatus.stopped", tone: "error" },
  failed: { label: "build.runStatus.failed", tone: "error" },
  running: { label: "build.runStatus.running" },
};

const WHEN: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };

/** The open run, and the conversation it was opened from. */
interface OpenRun {
  turnId: string;
  from?: string;
}

/**
 * Agent → Conversations (ADR-099 §5): two views of the same traffic. Conversations lists live
 * threads with their transcripts; Runs lists every answer, live and test, with its timeline. A
 * transcript's "Open run" moves the panel to that answer's run and back. The open conversation is in
 * the address, so the inbox can link to it (ADR-135 §5).
 */
export function RunsScreen({
  workspaceId,
  botId,
  view,
  conversationId,
  onOpenConversation,
}: {
  workspaceId: string;
  botId: string;
  view: "conversations" | "runs";
  conversationId: string | undefined;
  onOpenConversation: (conversationId: string | undefined) => void;
}) {
  const t = useT();
  const [run, setRun] = useState<OpenRun | undefined>(undefined);
  const crumbs = useAgentCrumbs(workspaceId, botId);
  const closeRun = () => setRun(undefined);
  const viewLink = (to: "conversations" | "runs", key: MessageKey) => (
    <Link
      to="/w/$workspaceId/b/$botId/runs"
      params={{ workspaceId, botId }}
      search={{ view: to }}
      className={SEGMENT_ITEM}
      aria-current={view === to ? "page" : undefined}
      onClick={closeRun}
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
        run ? (
          <RunPanel
            workspaceId={workspaceId}
            botId={botId}
            turnId={run.turnId}
            onClose={() => {
              closeRun();
              if (run.from) onOpenConversation(undefined);
            }}
            {...(run.from ? { onBack: closeRun } : {})}
          />
        ) : conversationId ? (
          <ConversationPanel
            key={conversationId}
            workspaceId={workspaceId}
            botId={botId}
            conversationId={conversationId}
            onClose={() => onOpenConversation(undefined)}
            onOpenRun={(turnId) => setRun({ turnId, from: conversationId })}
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
          <RunList workspaceId={workspaceId} botId={botId} open={run?.turnId} onOpen={(turnId) => setRun({ turnId })} />
        ) : (
          <ConversationList
            workspaceId={workspaceId}
            botId={botId}
            open={conversationId}
            onOpen={(id) => {
              closeRun();
              onOpenConversation(id);
            }}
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
  const { t, locale, formatNumber } = useLocale();
  const when = useMemo(() => new Intl.DateTimeFormat(locale, WHEN), [locale]);
  const [failedOnly, setFailedOnly] = useState(false);
  const runs = useAgentRuns(workspaceId, botId, failedOnly);
  const list = runs.data ?? [];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-end">
        <fieldset className="wk-segments m-0" aria-label={t("build.runs.show")}>
          <button
            type="button"
            className={SEGMENT_ITEM}
            aria-pressed={!failedOnly}
            onClick={() => setFailedOnly(false)}
          >
            {t("build.runs.all")}
          </button>
          <button type="button" className={SEGMENT_ITEM} aria-pressed={failedOnly} onClick={() => setFailedOnly(true)}>
            {t("build.runs.problems")}
          </button>
        </fieldset>
      </div>
      {runs.error ? (
        <ProblemBanner error={runs.error} />
      ) : !runs.isPending && list.length === 0 ? (
        <div className="wk-dashboard-table">
          <EmptyState
            title={failedOnly ? t("build.runs.noProblems") : t("build.runs.empty")}
            detail={failedOnly ? t("build.runs.noProblemsDetail") : t("build.runs.emptyDetail")}
          />
        </div>
      ) : (
        <div className="wk-dashboard-table">
          <Table label={t("build.runs.table")} fixed={open !== undefined}>
            <THead>
              <tr>
                <Th>{t("build.runs.col.message")}</Th>
                <Th>{t("build.runs.col.result")}</Th>
                {/* With a run open, its panel shows time and tokens, so the list keeps the columns that fit. */}
                {open ? null : <Th>{t("build.runs.col.time")}</Th>}
                {open ? null : <Th>{t("build.runs.col.tokens")}</Th>}
                {open ? null : <Th>{t("build.runs.col.when")}</Th>}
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
                            {r.input || t("build.runs.noText")}
                          </span>
                          <span className="truncate text-small text-tertiary">
                            {[
                              r.mode === "live" ? t("build.runs.live") : t("build.runs.test"),
                              t("build.run.toolCalls", { count: r.toolCalls }),
                              ...(r.errors ? [t("build.runs.problemCount", { count: r.errors })] : []),
                              ...(open ? [when.format(new Date(r.startedAt))] : []),
                            ].join(" · ")}
                          </span>
                        </span>
                      </Td>
                      <Td>
                        <Badge {...(STATUS[r.status].tone ? { tone: STATUS[r.status].tone } : {})}>
                          {t(STATUS[r.status].label)}
                        </Badge>
                      </Td>
                      {open ? null : (
                        <Td>
                          <span className="tabular-nums">{fmtMs(r.ms ?? undefined, t, locale)}</span>
                        </Td>
                      )}
                      {open ? null : (
                        <Td>
                          <span className="tabular-nums">
                            {r.tokens ? `${formatNumber(r.tokens.input)} / ${formatNumber(r.tokens.output)}` : "–"}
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
            <h3 className="text-body font-semibold text-primary">{t("build.runs.conversation")}</h3>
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
