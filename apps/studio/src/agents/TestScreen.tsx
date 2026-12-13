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
  // ADR-098: the run beside the chat, and the graph above its timeline, keep the sizes dragged to.
  const runPane = usePane("test.run", PANES.run);
  const graphPane = usePane("test.graph", PANES.runGraph);

  return (
    <AppShell
      title={<AgentBreadcrumb workspaceId={workspaceId} page="Test" />}
      workspaceId={workspaceId}
      botId={botId}
      active="Test"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      inspector={
        <aside
          id="test-run"
          aria-label="Live run"
          className="wk-pane-end flex flex-col border-s border-hairline bg-surface"
          style={paneStyle(runPane.size, runPane.spec)}
        >
          <ResizeHandle
            edge="inline-start"
            size={runPane.size}
            spec={runPane.spec}
            label="Resize the live run"
            controls="test-run"
            onResize={runPane.resize}
            onCommit={runPane.commit}
          />
          <div
            id="test-graph"
            className="wk-pane-top border-b border-hairline"
            style={paneStyle(graphPane.size, graphPane.spec)}
          >
            <AgentGraph spec={spec} active={active} used={used} label="What is working" />
            <ResizeHandle
              edge="block-end"
              size={graphPane.size}
              spec={graphPane.spec}
              label="Resize the graph"
              controls="test-graph"
              onResize={graphPane.resize}
              onCommit={graphPane.commit}
            />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-body font-semibold text-primary">
                {shown ? `Run ${order.indexOf(shown) + 1} of ${order.length}` : "Run"}
              </h2>
              {order.length > 1 ? (
                <div className="flex gap-2">
                  {order.map((id, i) => (
                    <Chip key={id} pressed={id === shown} onClick={() => setShown(id)}>
                      {i + 1}
                    </Chip>
                  ))}
                </div>
              ) : null}
            </div>
            {shown ? <RunSummary events={shownEvents} /> : null}
            <Timeline
              events={shownEvents}
              empty="Send a message: each step the agent takes appears here as it happens."
            />
          </div>
        </aside>
      }
    >
      <div className="flex h-full flex-col">
        <ConflictBanner />
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-6 py-3">
          <p className="text-small text-secondary">Testing the draft. Test conversations are never billed.</p>
          <Button size="compact" icon={<RotateCcw className="size-icon-sm" strokeWidth={1.75} />} onClick={reset}>
            New chat
          </Button>
        </div>
        <div className="mx-auto flex min-h-0 w-full max-w-chat-column flex-1 flex-col">
          <TranscriptList
            label="Test conversation"
            items={items}
            footer={
              transcript.running && !answeredLast ? (
                <BotLine look={look} answering>
                  <TypingIndicator words={`${liveStatus(currentEvents)}…`} />
                </BotLine>
              ) : null
            }
            empty={
              <div className="flex flex-col items-center gap-6">
                <EmptyState
                  title="Talk to your agent"
                  detail={spec.greeting || "Ask what your customers would ask. You are testing the latest draft."}
                />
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
            placeholder="Message your agent…"
            label="Message the agent"
          />
        </div>
      </div>
    </AppShell>
  );
}
