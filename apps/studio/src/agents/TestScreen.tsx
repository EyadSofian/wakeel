import {
  Button,
  Chip,
  Composer,
  EmptyState,
  PANES,
  paneStyle,
  ResizeHandle,
  TranscriptList,
  TypingIndicator,
} from "@wakeel/ui";
import { RotateCcw } from "lucide-react";
import { useLocale } from "../i18n";
import { AppShell } from "../shell/AppShell";
import { usePane } from "../shell/use-pane";
import { AgentBreadcrumb } from "./AgentBreadcrumb";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { liveStatus } from "./run-timeline";
import { RunSummary, Timeline } from "./Timeline";
import { BotLine, useTestChat } from "./test-chat";

/**
 * Test (ADR-079 §3): the full-screen test. The reply streams in the chat; beside it the graph
 * lights up the part that is working and the timeline grows step by step. Build's test dock
 * (ADR-089) uses the same chat.
 */
export function TestScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const { t, formatNumber } = useLocale();
  const {
    spec,
    transcript,
    items,
    send,
    reset,
    pending,
    order,
    shown,
    setShown,
    shownEvents,
    currentEvents,
    active,
    used,
    look,
    answeredLast,
  } = useTestChat(workspaceId, botId);
  // ADR-101: the run beside the chat, and the graph above its timeline, keep the sizes dragged to.
  const runPane = usePane("test.run", PANES.run);
  const graphPane = usePane("test.graph", PANES.runGraph);

  return (
    <AppShell
      title={<AgentBreadcrumb workspaceId={workspaceId} page={t("build.breadcrumb.test")} />}
      workspaceId={workspaceId}
      botId={botId}
      active="Test"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      inspector={
        <aside
          id="test-run"
          aria-label={t("build.test.liveRun")}
          className="wk-pane-end flex flex-col border-s border-hairline bg-surface"
          style={paneStyle(runPane.size, runPane.spec)}
        >
          <ResizeHandle
            edge="inline-start"
            size={runPane.size}
            spec={runPane.spec}
            label={t("build.test.resizeRun")}
            controls="test-run"
            onResize={runPane.resize}
            onCommit={runPane.commit}
          />
          <div
            id="test-graph"
            className="wk-pane-top border-b border-hairline"
            style={paneStyle(graphPane.size, graphPane.spec)}
          >
            <AgentGraph spec={spec} active={active} used={used} label={t("build.test.graph")} />
            <ResizeHandle
              edge="block-end"
              size={graphPane.size}
              spec={graphPane.spec}
              label={t("build.test.resizeGraph")}
              controls="test-graph"
              onResize={graphPane.resize}
              onCommit={graphPane.commit}
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-body font-semibold text-primary">
                {shown
                  ? t("build.test.runOf", {
                      n: formatNumber(order.indexOf(shown) + 1),
                      total: formatNumber(order.length),
                    })
                  : t("build.test.run")}
              </h2>
              {order.length > 1 ? (
                <div className="flex gap-2">
                  {order.map((id, i) => (
                    <Chip key={id} pressed={id === shown} onClick={() => setShown(id)}>
                      {formatNumber(i + 1)}
                    </Chip>
                  ))}
                </div>
              ) : null}
            </div>
            {shown ? <RunSummary events={shownEvents} /> : null}
            <Timeline events={shownEvents} empty={t("build.test.timelineEmpty")} />
          </div>
        </aside>
      }
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-6 py-3">
          <p className="text-small text-secondary">{t("build.test.draftNote")}</p>
          <Button size="compact" icon={<RotateCcw className="size-icon-sm" strokeWidth={1.75} />} onClick={reset}>
            {t("build.test.newChat")}
          </Button>
        </div>
        <div className="mx-auto flex min-h-0 w-full max-w-chat-column flex-1 flex-col">
          <TranscriptList
            label={t("build.test.conversation")}
            items={items}
            footer={
              transcript.running && !answeredLast ? (
                <BotLine look={look} answering>
                  <TypingIndicator words={`${liveStatus(currentEvents, t)}…`} />
                </BotLine>
              ) : null
            }
            empty={
              <div className="flex flex-col items-center gap-6">
                <EmptyState title={t("build.test.talk")} detail={spec.greeting || t("build.test.emptyDetail")} />
                {spec.starters.length > 0 ? (
                  <div className="flex flex-wrap justify-center gap-3">
                    {spec.starters.map((s) => (
                      <Chip key={s} pressed={false} onClick={() => void send(s)}>
                        <span dir="auto">{s}</span>
                      </Chip>
                    ))}
                  </div>
                ) : null}
              </div>
            }
          />
          <Composer
            variant="floating"
            onSend={(text) => void send(text)}
            disabled={transcript.running || Boolean(pending)}
            placeholder={t("build.test.placeholder")}
            label={t("build.test.messageLabel")}
            sendLabel={t("build.test.send")}
            sendHint={t("build.test.sendHint")}
          />
        </div>
      </div>
    </AppShell>
  );
}
