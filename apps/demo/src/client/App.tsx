import {
  applyEvent,
  Composer,
  emptyTranscript,
  HandoffBanner,
  MessageBubble,
  requestFailed,
  settledText,
  startTurn,
  type Transcript,
  type TranscriptEntry,
  TranscriptError,
  TranscriptList,
  TypingIndicator,
  userMessage,
  userPostback,
} from "@wakeel/ui";
import { Bot, RotateCcw } from "lucide-react";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { DemoProblem, type Outgoing, sendMessage } from "./api";

const STORAGE_KEY = "wakeel-demo-ids";
/** Starters on the welcome screen: one per thing the bot does (prices, courses, figures, marketing). */
const SUGGESTIONS = [
  "بكام كورس البريمافيرا؟ أنا من مصر",
  "قارن لي بين كورس Revit وكورس AutoCAD",
  "كام lead جالنا امبارح؟",
  "إيه أكتر البوستات تفاعلاً الشهر ده؟",
];
const SLOW_TURN = {
  title: "تأخر الرد أكثر من المعتاد",
  fix: "أعد إرسال رسالتك، أو ابدأ محادثة جديدة.",
};

type Ids = { conversationId: string; userId: string };

const freshId = () => `demo_${crypto.randomUUID().replaceAll("-", "")}`;

/** Ids survive a reload so the conversation continues; storage may be blocked, then they are per tab. */
function loadIds(): Ids {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Ids | null;
    if (saved?.conversationId?.startsWith("demo_") && saved.userId?.startsWith("demo_")) return saved;
  } catch {
    // Private windows and blocked storage fall through to new ids.
  }
  return saveIds({ conversationId: freshId(), userId: freshId() });
}

function saveIds(ids: Ids): Ids {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Not saved: the conversation lasts as long as the tab.
  }
  return ids;
}

/**
 * The demo chat (ADR-061): one conversation with the published bot, rendered with the same
 * conversation components as the Studio emulator. A reload keeps the ids but not the transcript.
 */
export function App({ title }: { title: string }) {
  const [ids, setIds] = useState(loadIds);
  const [transcript, setTranscript] = useState<Transcript>(emptyTranscript);
  const busy = useRef(false);

  const run = useCallback(
    async (message: Outgoing) => {
      if (busy.current) return;
      busy.current = true;
      setTranscript((t) =>
        startTurn(
          message.type === "text" ? userMessage(t, message.text) : userPostback(t, message.value, message.label),
        ),
      );
      try {
        await sendMessage(ids, message, (event) => setTranscript((t) => applyEvent(t, event)));
        // A stream that closed without turn.completed (the server's follow-up limit passed) leaves the
        // turn open; say so rather than stopping the dots in silence.
        setTranscript((t) => (t.running ? requestFailed(t, SLOW_TURN) : t));
      } catch (error) {
        const problem = error instanceof DemoProblem ? error.problem : { title: "حدث خطأ غير متوقع" };
        setTranscript((t) => requestFailed(t, problem));
      } finally {
        busy.current = false;
      }
    },
    [ids],
  );

  const restart = () => {
    setIds(saveIds({ conversationId: freshId(), userId: freshId() }));
    setTranscript(emptyTranscript());
  };

  const send = (action: Parameters<NonNullable<Parameters<typeof MessageBubble>[0]["onAction"]>>[0]) =>
    void run(
      action.type === "say"
        ? { type: "text", text: action.text }
        : { type: "postback", value: action.value, label: action.label },
    );
  const isBot = (e: TranscriptEntry | undefined) =>
    e !== undefined && (e.kind === "partial" || (e.kind === "message" && e.direction === "out"));

  const items = transcript.items.map((entry, i) => ({
    key: entry.key,
    side:
      entry.kind === "message" || entry.kind === "partial"
        ? entry.kind === "message" && entry.direction === "in"
          ? ("user" as const)
          : ("bot" as const)
        : ("system" as const),
    node: isBot(entry) ? (
      // The avatar and name mark where the assistant starts speaking; follow-ups line up under it.
      <BotRow first={!isBot(transcript.items[i - 1])}>
        <Entry entry={entry} onAction={send} />
      </BotRow>
    ) : (
      <Entry entry={entry} onAction={send} />
    ),
  }));

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="z-10 border-b border-hairline wk-glass-bar">
        <div className="mx-auto flex max-w-chat-column items-center justify-between gap-4 px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar />
            <div className="flex min-w-0 flex-col">
              <h1 dir="auto" className="truncate text-body font-medium text-primary">
                {title}
              </h1>
              <p className="flex items-center gap-2 text-micro text-secondary">
                <span className="size-status-dot rounded-full bg-success" aria-hidden="true" />
                متاح الآن · نسخة تجريبية للاختبار الداخلي
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={restart}
            className="inline-flex h-control-sm shrink-0 items-center gap-2 rounded-full border border-hairline bg-surface px-4 text-small font-medium text-primary wk-press hover:bg-subtle"
          >
            <RotateCcw className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
            محادثة جديدة
          </button>
        </div>
      </header>
      <main className="mx-auto flex min-h-0 w-full max-w-chat-column flex-1 flex-col">
        <TranscriptList
          label="المحادثة"
          items={items}
          footer={
            transcript.running && !answered(transcript.items) ? (
              <BotRow first={!isBot(transcript.items.at(-1))}>
                <TypingIndicator label="يكتب…" />
              </BotRow>
            ) : null
          }
          empty={<Welcome title={title} onPick={(text) => void run({ type: "text", text })} />}
        />
      </main>
      <Composer
        variant="floating"
        onSend={(text) => void run({ type: "text", text })}
        placeholder="اكتب رسالتك…"
        label="رسالة إلى المساعد"
      />
    </div>
  );
}

function Avatar({ large = false }: { large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full border border-accent-border bg-accent-subtle text-accent-text ${
        large ? "size-tile-lg" : "size-control"
      }`}
    >
      <Bot className={large ? "size-icon-lg" : "size-icon"} strokeWidth={1.75} />
    </span>
  );
}

function BotRow({ first, children }: { first: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      {first ? <Avatar /> : <span className="w-control shrink-0" aria-hidden="true" />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {first ? <span className="text-micro text-tertiary">المساعد</span> : null}
        {children}
      </div>
    </div>
  );
}

function Welcome({ title, onPick }: { title: string; onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col items-center gap-6 px-5 py-10 text-center">
      <Avatar large />
      <div className="flex flex-col gap-2">
        <p dir="auto" className="text-heading text-primary">
          أهلاً، أنا {title}
        </p>
        <p className="text-body text-secondary">اسأل عن أي دورة أو سعر، أو عن أرقام الشركة.</p>
      </div>
      <div className="flex w-full max-w-chat-column flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-full border border-hairline bg-surface px-5 py-3 text-small text-primary shadow-node wk-press hover:bg-subtle"
          >
            <span dir="auto">{s}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function answered(items: readonly TranscriptEntry[]): boolean {
  const last = items.at(-1);
  return last !== undefined && !(last.kind === "message" && last.direction === "in");
}

function Entry({
  entry,
  onAction,
}: {
  entry: TranscriptEntry;
  onAction: Parameters<typeof MessageBubble>[0]["onAction"];
}) {
  switch (entry.kind) {
    case "message":
      return (
        <MessageBubble
          direction={entry.direction}
          payload={entry.payload}
          citations={entry.citations}
          onAction={onAction}
          disabled={!entry.live}
        />
      );
    case "partial":
      // Text still being written (ADR-062): drawn as the bot's bubble; the final message replaces it.
      return (
        <MessageBubble
          direction="out"
          payload={{ type: "text", text: settledText(entry.text) || "…", format: "markdown" }}
          citations={[]}
          onAction={onAction}
          disabled
        />
      );
    case "error":
    case "problem":
      return <TranscriptError title={entry.title} fix={entry.fix} />;
    case "handoff":
      return <HandoffBanner reason={entry.reason} />;
    case "ended":
      return <p className="py-4 text-center text-small text-secondary">انتهت المحادثة.</p>;
    case "footer":
      return null;
  }
}
