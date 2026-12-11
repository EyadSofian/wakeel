import type { AgentRunEvent, BridgeEvent } from "@wakeel/contracts";
import {
  applyEvent,
  Button,
  Chip,
  Composer,
  EmptyState,
  emptyTranscript,
  HandoffBanner,
  MessageBubble,
  partialPayload,
  requestFailed,
  startTurn,
  type Transcript,
  TranscriptError,
  type TranscriptItem,
  TranscriptList,
  TurnFooter,
  TypingIndicator,
  userMessage,
} from "@wakeel/ui";
import { RotateCcw, ShieldCheck } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { AppShell } from "../shell/AppShell";
import { AgentGraph } from "./AgentGraph";
import { AgentActions, ConflictBanner } from "./AgentLayout";
import { agentPaths, fetchRun, openAgentEvents } from "./api";
import { agentLook } from "./appearance";
import { Breadcrumb } from "./Breadcrumb";
import { graphNodeOf, liveStatus } from "./run-timeline";
import { useAgent } from "./store";
import { RunSummary, Timeline } from "./Timeline";
import { streamBridge } from "./transport";

/**
 * Test (ADR-079 §3): talk to the draft as a user would, and watch it work. The reply streams in the
 * chat; beside it the graph lights up the part that is working and the timeline grows step by step.
 * Actions that need approval stop with Approve and Reject in the chat. Test traffic is never billed.
 */

const newChat = () => `test-${Math.random().toString(36).slice(2, 10)}`;

interface Pending {
  turnId: string;
  actions: { callId: string; tool: string; input: string }[];
}

export function TestScreen({ workspaceId, botId }: { workspaceId: string; botId: string }) {
  const spec = useAgent((s) => s.spec);
  const flush = useAgent((s) => s.flush);
  const [chat, setChat] = useState(newChat);
  const [transcript, setTranscript] = useState<Transcript>(emptyTranscript);
  const [runs, setRuns] = useState<Record<string, AgentRunEvent[]>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [shown, setShown] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const [deciding, setDeciding] = useState(false);
  const live = useRef<() => void>(undefined);

  const toolOwner = useCallback(
    (tool: string) => {
      if (spec.knowledge.some((k) => `search_${k.name.replace(/^search_/, "")}` === tool)) {
        const k = spec.knowledge.find((x) => `search_${x.name.replace(/^search_/, "")}` === tool);
        return k ? `knowledge:${k.name}` : undefined;
      }
      if (spec.subagents.some((s) => s.name === tool)) return `subagent:${tool}`;
      const declared = spec.tools.find((t) => t.name === tool || tool.startsWith(`${t.name}_`));
      return declared ? `tool:${declared.name}` : undefined;
    },
    [spec],
  );

  const addEvent = useCallback((turnId: string, event: AgentRunEvent) => {
    setRuns((r) => ({ ...r, [turnId]: [...(r[turnId] ?? []), event] }));
    setOrder((o) => (o.includes(turnId) ? o : [...o, turnId]));
    setShown(turnId);
    if (event.type === "approval_required") setPending({ turnId, actions: event.actions });
  }, []);

  // One live stream per test conversation, opened with its first message.
  const ensureLive = useCallback(() => {
    if (live.current) return;
    live.current = openAgentEvents(workspaceId, botId, chat, (frame) => addEvent(frame.turnId, frame.event));
  }, [workspaceId, botId, chat, addEvent]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: closes the live stream when the chat is replaced.
  useEffect(
    () => () => {
      live.current?.();
      live.current = undefined;
    },
    [chat],
  );

  /** The stored run replaces what the live stream showed: it is complete even if a frame was missed. */
  const reconcile = useCallback(
    async (turnId: string) => {
      try {
        const run = await fetchRun(workspaceId, botId, turnId);
        setRuns((r) => ({ ...r, [turnId]: run.events }));
        setOrder((o) => (o.includes(turnId) ? o : [...o, turnId]));
      } catch {
        // The live events stay; the run is in Runs once stored.
      }
    },
    [workspaceId, botId],
  );

  const stream = useCallback(
    async (path: string, body: unknown) => {
      let finished: string | undefined;
      const apply = (e: BridgeEvent) => {
        setTranscript((t) => applyEvent(t, e));
        if (e.type === "turn.completed" && e.turnId) finished = e.turnId;
      };
      try {
        await streamBridge(path, body, apply);
      } catch (error) {
        const problem =
          error instanceof ApiError
            ? { title: error.problem.title, fix: error.problem.fix }
            : { title: "The test chat lost its connection", fix: "Check your connection and send the message again." };
        setTranscript((t) => requestFailed(t, problem));
        return;
      }
      if (finished) await reconcile(finished);
    },
    [reconcile],
  );

  const send = useCallback(
    async (text: string) => {
      setTranscript((t) => startTurn(userMessage(t, text)));
      setPending(undefined);
      await flush();
      ensureLive();
      await stream(`${agentPaths.emulator(workspaceId, botId)}/conversations/${chat}/messages`, {
        userId: "builder",
        message: { type: "text", text },
      });
    },
    [flush, ensureLive, stream, workspaceId, botId, chat],
  );

  const decide = useCallback(
    async (decision: "approve" | "reject") => {
      if (!pending) return;
      setDeciding(true);
      setPending(undefined);
      setTranscript((t) => startTurn(t));
      await stream(`${agentPaths.test(workspaceId, botId, chat)}/approval`, {
        decisions: pending.actions.map((a) => ({ callId: a.callId, decision })),
      });
      setDeciding(false);
    },
    [pending, stream, workspaceId, botId, chat],
  );

  const reset = () => {
    live.current?.();
    live.current = undefined;
    setChat(newChat());
    setTranscript(emptyTranscript());
    setRuns({});
    setOrder([]);
    setShown(undefined);
    setPending(undefined);
  };

  const shownEvents = shown ? (runs[shown] ?? []) : [];
  const latest = order.at(-1);
  const currentEvents = latest ? (runs[latest] ?? []) : [];
  const look = agentLook(spec.appearance, botId);
  const { active, used } = useMemo(() => {
    const a = new Set<string>();
    const u = new Set<string>();
    const open = new Map<string, string>();
    for (const e of shownEvents) {
      const node = graphNodeOf(e, toolOwner);
      if (!node) continue;
      u.add(node);
      if (e.type === "step_started") open.set(`step:${e.stepId}`, node);
      if (e.type === "step_finished") open.delete(`step:${e.stepId}`);
      if (e.type === "tool_started") open.set(`tool:${e.callId}`, node);
      if (e.type === "tool_finished") open.delete(`tool:${e.callId}`);
    }
    const finished = shownEvents.some((e) => e.type === "run_finished");
    if (!finished) for (const n of open.values()) a.add(n);
    return { active: a, used: u };
  }, [shownEvents, toolOwner]);

  const items = useMemo<TranscriptItem[]>(() => {
    const out: TranscriptItem[] = transcript.items.map((entry) => ({
      key: entry.key,
      side:
        entry.kind === "partial"
          ? "bot"
          : entry.kind === "message"
            ? entry.direction === "in"
              ? "user"
              : "bot"
            : "system",
      node:
        entry.kind === "message" ? (
          entry.direction === "in" ? (
            <MessageBubble
              direction="in"
              payload={entry.payload}
              citations={entry.citations}
              onAction={(a) => a.type === "say" && void send(a.text)}
              disabled={!entry.live}
            />
          ) : (
            <BotLine look={look}>
              <MessageBubble
                direction="out"
                payload={entry.payload}
                citations={entry.citations}
                onAction={(a) => a.type === "say" && void send(a.text)}
                disabled={!entry.live}
              />
            </BotLine>
          )
        ) : entry.kind === "partial" ? (
          <BotLine look={look} answering>
            <MessageBubble
              direction="out"
              payload={partialPayload(entry)}
              citations={[]}
              onAction={() => undefined}
              disabled
            />
          </BotLine>
        ) : entry.kind === "error" || entry.kind === "problem" ? (
          <TranscriptError title={entry.title} fix={entry.fix} />
        ) : entry.kind === "handoff" ? (
          <HandoffBanner reason={entry.reason} />
        ) : entry.kind === "footer" ? (
          <TurnFooter>
            <button
              type="button"
              className="rounded-xs tabular-nums hover:text-primary"
              onClick={() => entry.turnId && setShown(entry.turnId)}
            >
              {(entry.durationMs / 1000).toFixed(1)} s · show this run
            </button>
          </TurnFooter>
        ) : null,
    }));
    if (pending) {
      out.push({
        key: `approval-${pending.turnId}`,
        side: "system",
        node: <ApprovalCard pending={pending} disabled={deciding} onDecide={(d) => void decide(d)} />,
      });
    }
    return out;
  }, [transcript.items, pending, deciding, decide, send, look]);

  const answeredLast = (() => {
    const last = transcript.items.at(-1);
    return last !== undefined && !(last.kind === "message" && last.direction === "in");
  })();

  return (
    <AppShell
      title={<Breadcrumb workspaceId={workspaceId} page="Test" />}
      workspaceId={workspaceId}
      botId={botId}
      active="Test"
      actions={<AgentActions workspaceId={workspaceId} botId={botId} />}
      inspector={
        <aside
          aria-label="Live run"
          className="flex w-inspector-max shrink-0 flex-col border-s border-hairline bg-surface"
        >
          <div className="h-picker-height shrink-0 border-b border-hairline">
            <AgentGraph spec={spec} active={active} used={used} label="What is working" />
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

function ApprovalCard({
  pending,
  disabled,
  onDecide,
}: {
  pending: Pending;
  disabled: boolean;
  onDecide: (d: "approve" | "reject") => void;
}) {
  return (
    <section
      aria-label="Approval needed"
      className="flex flex-col gap-4 rounded-md border border-cat-human-border bg-cat-human-subtle px-5 py-4"
    >
      <p className="flex items-center gap-3 text-body font-medium text-primary">
        <ShieldCheck className="size-icon text-cat-human" strokeWidth={1.75} aria-hidden="true" />
        The agent wants to do {pending.actions.length === 1 ? "this" : "these"}. Approve?
      </p>
      <ul className="flex flex-col gap-2">
        {pending.actions.map((a) => (
          <li key={a.callId} className="flex flex-col gap-1">
            <span className="text-body font-medium text-primary">{a.tool}</span>
            <code dir="auto" className="whitespace-pre-wrap break-words font-mono text-code-small text-secondary">
              {a.input}
            </code>
          </li>
        ))}
      </ul>
      <div className="flex gap-3">
        <Button variant="primary" disabled={disabled} onClick={() => onDecide("approve")}>
          Approve
        </Button>
        <Button disabled={disabled} onClick={() => onDecide("reject")}>
          Reject
        </Button>
      </div>
    </section>
  );
}

/**
 * A bot line in the test chat: the agent's own tile beside what it says. While it answers, the tile
 * carries the light (ADR-082), and stops when the answer is complete.
 */
function BotLine({
  look,
  answering = false,
  children,
}: {
  look: ReturnType<typeof agentLook>;
  answering?: boolean;
  children: ReactNode;
}) {
  const Glyph = look.icon;
  return (
    <div className="flex w-full items-start gap-4">
      <span className={`wk-chat-avatar ${look.tile} ${answering ? "wk-processing wk-glow" : ""}`} aria-hidden="true">
        <Glyph className="size-icon" weight="duotone" />
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
