import {
  applyEvent,
  Button,
  Composer,
  EmptyState,
  emptyTranscript,
  HandoffBanner,
  MessageBubble,
  requestFailed,
  startTurn,
  type Transcript,
  type TranscriptEntry,
  TranscriptError,
  TranscriptList,
  TypingIndicator,
  userMessage,
  userPostback,
} from "@wakeel/ui";
import { RotateCcw } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { DemoProblem, type Outgoing, sendMessage } from "./api";

const STORAGE_KEY = "wakeel-demo-ids";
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

  const items = transcript.items.map((entry) => ({
    key: entry.key,
    side:
      entry.kind === "message" || entry.kind === "partial"
        ? entry.kind === "message" && entry.direction === "in"
          ? ("user" as const)
          : ("bot" as const)
        : ("system" as const),
    node: (
      <Entry
        entry={entry}
        onAction={(action) =>
          void run(
            action.type === "say"
              ? { type: "text", text: action.text }
              : { type: "postback", value: action.value, label: action.label },
          )
        }
      />
    ),
  }));

  return (
    <main className="mx-auto flex h-full w-full max-w-3xl flex-col bg-surface">
      <header className="flex items-center justify-between gap-4 border-b border-hairline px-6 py-4">
        <div className="flex min-w-0 flex-col">
          <h1 dir="auto" className="truncate text-title text-primary">
            {title}
          </h1>
          <p className="text-small text-secondary">نسخة تجريبية للاختبار الداخلي</p>
        </div>
        <Button
          size="compact"
          onClick={restart}
          icon={<RotateCcw className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />}
        >
          محادثة جديدة
        </Button>
      </header>
      <TranscriptList
        label="المحادثة"
        items={items}
        footer={transcript.running && !answered(transcript.items) ? <TypingIndicator label="يكتب…" /> : null}
        empty={
          <EmptyState
            title="اسأل عن أي دورة أو باقة"
            detail="مثلاً: بكام كورس البريمافيرا؟ أو: عدد الليدز النهارده كام؟"
          />
        }
      />
      <Composer
        onSend={(text) => void run({ type: "text", text })}
        placeholder="اكتب رسالتك…"
        label="رسالة إلى المساعد"
      />
    </main>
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
          payload={{ type: "text", text: entry.text, format: "markdown" }}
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
