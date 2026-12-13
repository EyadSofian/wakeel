import type { AgentRunEvent, BridgeEvent } from "@wakeel/contracts/browser";
import {
  applyEvent,
  Button,
  emptyTranscript,
  HandoffBanner,
  isPageCardsEntry,
  MessageBubble,
  partialPayload,
  renderKey,
  requestFailed,
  startTurn,
  type Transcript,
  TranscriptError,
  type TranscriptItem,
  TurnFooter,
  userMessage,
} from "@wakeel/ui";
import { ShieldCheck } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { useLocale, useProblemText, useT } from "../i18n";
import { agentPaths, fetchRun, openAgentEvents } from "./api";
import { agentLook } from "./appearance";
import { graphNodeOf } from "./run-timeline";
import { useAgent } from "./store";
import { streamBridge } from "./transport";

/**
 * The test chat (ADR-079 §3), shared by the Test page and Build's test dock (ADR-089) so the two
 * cannot drift: talk to the draft as a user would, and follow each run's events as they arrive.
 * Actions that need approval stop with Approve and Reject in the chat. Test traffic is never billed.
 */

const newChat = () => `test-${Math.random().toString(36).slice(2, 10)}`;

interface Pending {
  turnId: string;
  actions: { callId: string; tool: string; input: string }[];
}

export function useTestChat(workspaceId: string, botId: string) {
  const { t, formatNumber } = useLocale();
  const say = useProblemText();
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
        setTranscript((current) => applyEvent(current, e));
        if (e.type === "turn.completed" && e.turnId) finished = e.turnId;
      };
      try {
        await streamBridge(path, body, apply);
      } catch (error) {
        const problem =
          error instanceof ApiError
            ? say(error.problem)
            : { title: t("build.chat.lostTitle"), fix: t("build.chat.lostFix") };
        setTranscript((current) => requestFailed(current, problem));
        return;
      }
      if (finished) await reconcile(finished);
    },
    [reconcile, t, say],
  );

  const send = useCallback(
    async (text: string) => {
      setTranscript((current) => startTurn(userMessage(current, text)));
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
      setTranscript((current) => startTurn(current));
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
      key: renderKey(entry),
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
            <BotLine look={look} continued={isPageCardsEntry(entry)}>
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
          <BotLine look={look} answering continued={isPageCardsEntry(entry)}>
            <MessageBubble
              direction="out"
              payload={partialPayload(entry)}
              citations={[]}
              onAction={() => undefined}
              disabled
              streaming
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
              dir="auto"
              className="rounded-xs tabular-nums hover:text-primary"
              onClick={() => entry.turnId && setShown(entry.turnId)}
            >
              {t("build.chat.showRun", {
                seconds: formatNumber(entry.durationMs / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
              })}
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
  }, [transcript.items, pending, deciding, decide, send, look, t, formatNumber]);

  const answeredLast = (() => {
    const last = transcript.items.at(-1);
    return last !== undefined && !(last.kind === "message" && last.direction === "in");
  })();

  return {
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
  };
}

export function ApprovalCard({
  pending,
  disabled,
  onDecide,
}: {
  pending: Pending;
  disabled: boolean;
  onDecide: (d: "approve" | "reject") => void;
}) {
  const t = useT();
  return (
    <section
      aria-label={t("build.approval.label")}
      className="flex flex-col gap-4 rounded-md border border-cat-human-border bg-cat-human-subtle px-5 py-4"
    >
      <p className="flex items-center gap-3 text-body font-medium text-primary">
        <ShieldCheck className="size-icon text-cat-human" strokeWidth={1.75} aria-hidden="true" />
        {t("build.approval.question", { count: pending.actions.length })}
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
          {t("build.approval.approve")}
        </Button>
        <Button disabled={disabled} onClick={() => onDecide("reject")}>
          {t("build.approval.reject")}
        </Button>
      </div>
    </section>
  );
}

/**
 * A bot line in the test chat: the agent's own tile beside what it says. While it answers, the tile
 * carries the light (ADR-082), and stops when the answer is complete.
 */
export function BotLine({
  look,
  answering = false,
  continued = false,
  children,
}: {
  look: ReturnType<typeof agentLook>;
  answering?: boolean;
  /** Part of the message above (its page cards, ADR-093): aligned with it, without a second avatar. */
  continued?: boolean;
  children: ReactNode;
}) {
  const Glyph = look.icon;
  return (
    <div className="flex w-full items-start gap-4">
      {continued ? (
        <span className={`wk-chat-avatar ${look.tile} invisible`} aria-hidden="true" />
      ) : (
        <span className={`wk-chat-avatar ${look.tile} ${answering ? "wk-processing wk-glow" : ""}`} aria-hidden="true">
          <Glyph className="size-icon" weight="duotone" />
        </span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
