import type { BridgeEvent } from "@wakeel/contracts";
import {
  applyEvent,
  emptyTranscript,
  MessageBubble,
  requestFailed,
  settledText,
  startTurn,
  type Transcript,
  type TranscriptEntry,
  TranscriptList,
  TypingIndicator,
  userMessage,
  userPostback,
} from "@wakeel/ui";
import {
  ArrowUp,
  ArrowUpLeft,
  Bot,
  ChartColumn,
  CircleAlert,
  Headset,
  type LucideIcon,
  Megaphone,
  RotateCcw,
  Scale,
  SquarePen,
  Tag,
} from "lucide-react";
import { type FormEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { DemoProblem, followTurn, type Outgoing, sendMessage } from "./api";
import markUrl from "./assets/wakeelk-mark.png";
import { clearHistory, loadHistory, saveHistory } from "./history";

const STORAGE_KEY = "wakeel-demo-ids";
/** Starters on the welcome screen: one per thing the bot does (prices, courses, figures, marketing). */
const SUGGESTIONS: readonly { text: string; icon: LucideIcon }[] = [
  { text: "بكام كورس البريمافيرا؟ أنا من مصر", icon: Tag },
  { text: "قارن لي بين كورس Revit وكورس AutoCAD", icon: Scale },
  { text: "كام lead جالنا امبارح؟", icon: ChartColumn },
  { text: "إيه أكتر البوستات تفاعلاً الشهر ده؟", icon: Megaphone },
];
/** The platform's own name under the message box (brand identity, ADR-054). */
const POWERED_BY = "يعمل بواسطة وكيلك";
const SLOW_TURN = {
  title: "تأخر الرد أكثر من المعتاد",
  fix: "أعد إرسال رسالتك، أو ابدأ محادثة جديدة.",
};
/**
 * What a visitor sees when a turn fails without a message from the bot. The Bridge's own error text
 * is written for the bot's builder ("did not finish within 12 attempts … raise the limit"), in
 * English; a customer must never see it. The trace keeps the details.
 */
const TURN_FAILED = {
  title: "تعذّر إكمال الرد",
  fix: "أعد المحاولة بعد لحظات. إذا تكرر ذلك، ابدأ محادثة جديدة.",
};

type Ids = { conversationId: string; userId: string };

const freshId = () => `demo_${crypto.randomUUID().replaceAll("-", "")}`;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Ids survive a reload so the conversation continues; storage may be blocked, then they are per tab. */
function loadIds(): Ids {
  try {
    const saved = JSON.parse(storage()?.getItem(STORAGE_KEY) ?? "null") as Ids | null;
    if (saved?.conversationId?.startsWith("demo_") && saved.userId?.startsWith("demo_")) return saved;
  } catch {
    // Private windows and blocked storage fall through to new ids.
  }
  return saveIds({ conversationId: freshId(), userId: freshId() });
}

function saveIds(ids: Ids): Ids {
  try {
    storage()?.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Not saved: the conversation lasts as long as the tab.
  }
  return ids;
}

/** The entry shown before position `i`; a turn's footer is never shown, so it is skipped. */
const shownBefore = (items: readonly TranscriptEntry[], i: number) =>
  items.slice(0, i).findLast((e) => e.kind !== "footer");

const isBot = (e: TranscriptEntry | undefined) =>
  e !== undefined && (e.kind === "partial" || (e.kind === "message" && e.direction === "out"));

/**
 * The demo chat (ADR-061): one conversation with the published bot, for customers on a phone first.
 * The bot's answers run the full width of the column; a reload shows the same conversation.
 */
export function App({ title }: { title: string }) {
  const [ids, setIds] = useState(loadIds);
  const [transcript, setTranscript] = useState<Transcript>(() => loadHistory(storage(), ids.conversationId));
  const busy = useRef(false);
  const last = useRef<Outgoing | undefined>(undefined);

  useEffect(() => {
    if (!transcript.running) saveHistory(storage(), ids.conversationId, transcript);
  }, [transcript, ids.conversationId]);

  const run = useCallback(
    async (message: Outgoing, echo = true) => {
      if (busy.current) return;
      busy.current = true;
      last.current = message;
      setTranscript((t) => {
        const shown = echo
          ? message.type === "text"
            ? userMessage(t, message.text)
            : userPostback(t, message.value, message.label)
          : { ...t, items: t.items.filter((i) => i.kind !== "problem" && i.kind !== "error") };
        return startTurn(shown);
      });
      // The turn the stream belongs to, and whether it ended: a dropped stream is followed, not failed.
      let turnId: string | undefined;
      let ended = false;
      const onEvent = (event: BridgeEvent) => {
        if (event.turnId) turnId = event.turnId;
        if (event.type === "turn.completed") ended = true;
        setTranscript((t) => applyEvent(t, event));
      };
      try {
        let refused: DemoProblem | undefined;
        try {
          await sendMessage(ids, message, onEvent);
        } catch (error) {
          // The server refused the message (limits, validation): nothing is running to follow.
          if (error instanceof DemoProblem) refused = error;
        }
        // The phone dropped the stream (app switched, network changed) while the bot kept answering:
        // follow the same turn instead of telling the visitor to try again.
        if (!refused && !ended && turnId) ended = await followTurn(ids, turnId, onEvent);
        if (refused) setTranscript((t) => requestFailed(t, refused.problem));
        else if (!ended) setTranscript((t) => (t.running ? requestFailed(t, turnId ? SLOW_TURN : TURN_FAILED) : t));
      } finally {
        busy.current = false;
      }
    },
    [ids],
  );

  const restart = () => {
    if (busy.current) return;
    clearHistory(storage());
    last.current = undefined;
    setIds(saveIds({ conversationId: freshId(), userId: freshId() }));
    setTranscript(emptyTranscript());
  };
  const retry = last.current ? () => void run(last.current as Outgoing, false) : undefined;

  const send = (action: Parameters<NonNullable<Parameters<typeof MessageBubble>[0]["onAction"]>>[0]) =>
    void run(
      action.type === "say"
        ? { type: "text", text: action.text }
        : { type: "postback", value: action.value, label: action.label },
    );

  const items = transcript.items.flatMap((entry, i) => {
    const before = shownBefore(transcript.items, i);
    // Only the newest entry offers a retry: an older one would resend whatever was sent last.
    // The turn's footer entry is never shown, so it does not count as newer.
    const latest = !transcript.running && transcript.items.slice(i + 1).every((later) => later.kind === "footer");
    const node = renderEntry({
      entry,
      before,
      onAction: send,
      onRetry: latest ? retry : undefined,
      onRestart: restart,
    });
    if (node === null) return [];
    const side =
      entry.kind === "message" && entry.direction === "in"
        ? ("user" as const)
        : entry.kind === "message" || entry.kind === "partial"
          ? ("bot" as const)
          : ("system" as const);
    return [{ key: entry.key, side, node: isBot(entry) ? <BotTurn first={!isBot(before)}>{node}</BotTurn> : node }];
  });
  const waiting = transcript.running && !answered(transcript.items);

  return (
    <div className="demo-chat flex h-full flex-col bg-surface">
      <header className="demo-safe-top shrink-0 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-chat-column items-center gap-4 px-6 py-4">
          <Avatar />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 dir="auto" className="truncate text-title text-primary">
              {title}
            </h1>
            <p className="flex items-center gap-2 text-small text-secondary">
              <span className="size-status-dot shrink-0 rounded-full bg-success" aria-hidden="true" />
              {transcript.running ? "يكتب الآن…" : "متاح الآن"}
            </p>
          </div>
          <button
            type="button"
            onClick={restart}
            disabled={transcript.running}
            aria-label="محادثة جديدة"
            title="محادثة جديدة"
            className="inline-flex h-control-lg shrink-0 items-center justify-center gap-2 rounded-full border border-hairline bg-surface px-4 text-body font-medium text-primary wk-press hover:bg-subtle disabled:text-tertiary"
          >
            <SquarePen className="size-icon" strokeWidth={1.75} aria-hidden="true" />
            <span className="demo-wide-only">محادثة جديدة</span>
          </button>
        </div>
      </header>
      <main className="mx-auto flex min-h-0 w-full max-w-chat-column flex-1 flex-col">
        <TranscriptList
          label="المحادثة"
          newMessagesLabel="رسائل جديدة"
          items={items}
          footer={
            waiting ? (
              <BotTurn first={!isBot(shownBefore(transcript.items, transcript.items.length))}>
                <TypingIndicator label="يكتب…" />
              </BotTurn>
            ) : null
          }
          empty={<Welcome title={title} onPick={(text) => void run({ type: "text", text })} />}
        />
      </main>
      <ChatComposer onSend={(text) => void run({ type: "text", text })} busy={transcript.running} />
    </div>
  );
}

function Avatar({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const box = { sm: "size-tile-sm", md: "size-control-lg", lg: "size-tile-lg" }[size];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full border border-hairline bg-surface p-1 ${box}`}
    >
      <img src={markUrl} alt="" className="h-full w-full object-contain" />
    </span>
  );
}

/** A run of bot output: the first item names the assistant; the answers take the whole column. */
function BotTurn({ first, children }: { first: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {first ? (
        <span className="flex items-center gap-3 text-small font-medium text-secondary">
          <Avatar size="sm" />
          المساعد
        </span>
      ) : null}
      {children}
    </div>
  );
}

function Welcome({ title, onPick }: { title: string; onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col gap-8 px-2 py-8">
      <div className="flex flex-col items-center gap-5 text-center">
        <img src={markUrl} alt="" aria-hidden="true" className="size-rail object-contain" />
        <div className="flex flex-col gap-2">
          <p dir="auto" className="text-heading text-primary">
            أهلاً، أنا {title}
          </p>
          <p className="text-content text-secondary">اسأل عن أي دورة أو سعر، أو عن أرقام الشركة.</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-small font-medium text-tertiary">جرّب أن تسأل</p>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {SUGGESTIONS.map(({ text, icon: Icon }) => (
            <li key={text} className="flex">
              <button
                type="button"
                onClick={() => onPick(text)}
                className="flex min-h-control-lg w-full items-center gap-4 rounded-lg border border-hairline bg-surface px-4 py-4 text-start text-content text-primary wk-press hover:border-accent-border hover:bg-subtle"
              >
                <span className="flex size-tile shrink-0 items-center justify-center rounded-md bg-accent-subtle text-accent-text">
                  <Icon className="size-icon" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span dir="auto" className="flex-1">
                  {text}
                </span>
                <ArrowUpLeft className="size-icon-sm shrink-0 text-tertiary" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * The message box, docked at the bottom above the phone's home bar. Sending is refused while a reply
 * is being written, and the text stays in the box instead of being lost.
 */
function ChatComposer({ onSend, busy }: { onSend: (text: string) => void; busy: boolean }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const ready = !busy && text.trim() !== "";
  const send = () => {
    if (!ready) return;
    onSend(text.trim());
    setText("");
    ref.current?.focus();
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    send();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return (
    <form onSubmit={onSubmit} className="demo-safe-bottom shrink-0 border-t border-hairline bg-surface px-5 pt-4">
      <div className="mx-auto flex max-w-chat-column items-end gap-3 rounded-xl border border-hairline bg-subtle p-2 focus-within:border-accent-border focus-within:bg-surface">
        <textarea
          ref={ref}
          aria-label="رسالة إلى المساعد"
          dir="auto"
          rows={1}
          value={text}
          enterKeyHint="send"
          placeholder="اكتب رسالتك…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-picker-height min-h-control-lg flex-1 resize-none bg-transparent px-4 py-3 text-content text-primary placeholder:text-tertiary wk-focus-underline field-sizing-content"
        />
        <button
          type="submit"
          aria-label="إرسال"
          title="إرسال"
          disabled={!ready}
          className="flex size-control-lg shrink-0 items-center justify-center rounded-full bg-accent text-on-accent wk-press hover:bg-accent-hover disabled:bg-muted disabled:text-tertiary"
        >
          <ArrowUp className="size-icon" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      <p className="mx-auto flex max-w-chat-column flex-wrap items-center justify-center gap-x-3 gap-y-1 py-3 text-center text-micro text-tertiary">
        <span>قد يخطئ المساعد أحيانًا، فتحقّق من المعلومات المهمة.</span>
        <span className="inline-flex items-center gap-1">
          <img src={markUrl} alt="" aria-hidden="true" className="size-icon-sm object-contain" />
          {POWERED_BY}
        </span>
      </p>
    </form>
  );
}

/** A calm notice in the conversation: what happened in plain Arabic, and one way forward. */
function Notice({
  icon,
  title,
  fix,
  action,
}: {
  icon: ReactNode;
  title: string;
  fix?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <div role="status" className="flex items-start gap-4 rounded-lg border border-hairline bg-subtle px-5 py-4">
      <span className="pt-1 text-secondary">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <p className="text-content font-medium text-primary">{title}</p>
        {fix ? <p className="text-body text-secondary">{fix}</p> : null}
        {action}
      </div>
    </div>
  );
}

function NoticeButton({ onClick, icon, children }: { onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 inline-flex h-control-lg items-center gap-2 self-start rounded-full border border-hairline bg-surface px-5 text-body font-medium text-primary wk-press hover:bg-subtle"
    >
      {icon}
      {children}
    </button>
  );
}

function answered(items: readonly TranscriptEntry[]): boolean {
  const last = items.at(-1);
  return last !== undefined && !(last.kind === "message" && last.direction === "in");
}

/** One transcript entry as the visitor sees it; `null` when it is better left out. */
function renderEntry({
  entry,
  before,
  onAction,
  onRetry,
  onRestart,
}: {
  entry: TranscriptEntry;
  before: TranscriptEntry | undefined;
  onAction: Parameters<typeof MessageBubble>[0]["onAction"];
  onRetry: (() => void) | undefined;
  onRestart: () => void;
}): ReactNode {
  const retry = onRetry ? (
    <NoticeButton onClick={onRetry} icon={<RotateCcw className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />}>
      أعد المحاولة
    </NoticeButton>
  ) : null;
  const alert = <CircleAlert className="size-icon" strokeWidth={1.75} aria-hidden="true" />;
  switch (entry.kind) {
    case "message":
      return (
        <MessageBubble
          variant="chat"
          direction={entry.direction}
          payload={entry.payload}
          citations={entry.citations}
          onAction={onAction}
          disabled={!entry.live}
        />
      );
    case "partial":
      // Text still being written (ADR-062); the final message replaces it.
      return (
        <MessageBubble
          variant="chat"
          direction="out"
          payload={{ type: "text", text: settledText(entry.text) || "…", format: "markdown" }}
          citations={[]}
          disabled
        />
      );
    case "error":
      // The bot has already apologised in its own words; a second notice would only repeat it, so
      // only the way forward is offered.
      if (isBot(before)) return retry;
      return <Notice icon={alert} title={TURN_FAILED.title} fix={TURN_FAILED.fix} action={retry} />;
    case "problem":
      return <Notice icon={alert} title={entry.title} fix={entry.fix} action={retry} />;
    case "handoff":
      return (
        <Notice
          icon={<Headset className="size-icon" strokeWidth={1.75} aria-hidden="true" />}
          title="تم تحويل المحادثة إلى أحد زملائنا"
          fix="سيتواصل معك فريقنا هنا في أقرب وقت."
        />
      );
    case "ended":
      return (
        <Notice
          icon={<Bot className="size-icon" strokeWidth={1.75} aria-hidden="true" />}
          title="انتهت المحادثة"
          action={
            <NoticeButton
              onClick={onRestart}
              icon={<SquarePen className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />}
            >
              ابدأ محادثة جديدة
            </NoticeButton>
          }
        />
      );
    case "footer":
      return null;
  }
}
