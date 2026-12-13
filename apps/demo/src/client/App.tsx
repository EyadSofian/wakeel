import type { BridgeEvent, TypingActivity } from "@wakeel/contracts/browser";
import {
  applyEvent,
  emptyTranscript,
  MessageBubble,
  partialPayload,
  renderKey,
  requestFailed,
  Sheet,
  startTurn,
  type Transcript,
  type TranscriptEntry,
  TranscriptList,
  TypingIndicator,
  userMessage,
  userPostback,
} from "@wakeel/ui";
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpLeft,
  Bot,
  ChartColumn,
  Check,
  CircleAlert,
  Copy,
  Headset,
  History,
  type LucideIcon,
  Megaphone,
  Reply,
  RotateCcw,
  Scale,
  SquarePen,
  Tag,
  Timer,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { DemoProblem, followTurn, type Outgoing, sendMessage } from "./api";
import majedUrl from "./assets/majed-avatar.png";
import { type ChatSummary, forgetChat, listChats, loadHistory, type Mode, saveHistory } from "./history";
import { answerAt, answerText, copyText, isBot, orderAnswers } from "./reply";

const STORAGE_KEY = "wakeel-demo-ids";
/** Starters on the welcome screen: one per thing the bot does (prices, courses, figures, marketing). */
/** Who the visitor talks as (server: DemoMode). Customers meet Majed; the team gets the full agent. */
const MAJED = "ماجد";
const SUGGESTIONS: Record<Mode, readonly { text: string; icon: LucideIcon }[]> = {
  customer: [
    { text: "بكام كورس البريمافيرا؟ أنا من مصر", icon: Tag },
    { text: "قارن لي بين كورس Revit وكورس AutoCAD", icon: Scale },
    { text: "أنا مهندس كهرباء حديث التخرج، أبدأ بإيه؟", icon: UserRound },
  ],
  admin: [
    { text: "جبنا كام إيراد وصرفنا كام امبارح؟", icon: ChartColumn },
    { text: "إيه الإعلانات الشغالة؟ وابعتلي الكريتيف", icon: Megaphone },
    { text: "رتّبلي السيلز حسب التحصيل الشهر ده", icon: Scale },
  ],
};
/** How a reply to an earlier message reaches the bot; both agents are told to read it this way. */
const quoteFor = (quoted: string, text: string) => `↩️ ردًا على: «${quoted}»\n\n${text}`;
const QUOTE_CHARS = 280;
/** Who the team talks to: Engosoft's own assistant, under Engosoft's name only. */
const TEAM = "مساعد فريق إنجوسوفت";
/** The tab's name, so a shared link reads as Engosoft's and Majed's. */
const PAGE_TITLE: Record<Mode | "none", string> = {
  customer: "ماجد · مستشار إنجوسوفت التعليمي",
  admin: `${TEAM}`,
  none: "إنجوسوفت",
};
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

/** Where the bot's pictures come from (course pictures on the shop). */
const PICTURE_ORIGIN = "https://engosoft.com";

/**
 * Opens a connection to the pictures' host while the bot thinks, so a course picture starts at once
 * when its address arrives. A browser closes an idle preconnection after a few seconds, so the one in
 * the page's head is long gone by the second question; each message asks again.
 */
function warmPictures(): void {
  try {
    document.head.querySelector("link[data-warm]")?.remove();
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = PICTURE_ORIGIN;
    link.dataset["warm"] = "";
    document.head.appendChild(link);
  } catch {
    // Only a speed-up.
  }
}

type Ids = { conversationId: string; userId: string; mode?: Mode };

const freshId = () => `demo_${crypto.randomUUID().replaceAll("-", "")}`;

function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** A link may name the mode (?mode=customer sends a customer straight to Majed, without the choice). */
function linkMode(): Mode | undefined {
  try {
    const mode = new URLSearchParams(window.location.search).get("mode");
    return mode === "customer" || mode === "admin" ? mode : undefined;
  } catch {
    return undefined;
  }
}

/** Ids survive a reload so the conversation continues; storage may be blocked, then they are per tab. */
function loadIds(): Ids {
  const linked = linkMode();
  try {
    const saved = JSON.parse(storage()?.getItem(STORAGE_KEY) ?? "null") as Ids | null;
    if (
      saved?.conversationId?.startsWith("demo_") &&
      saved.userId?.startsWith("demo_") &&
      (linked === undefined || saved.mode === linked)
    )
      return {
        conversationId: saved.conversationId,
        userId: saved.userId,
        ...(saved.mode === "customer" || saved.mode === "admin" ? { mode: saved.mode } : {}),
      };
  } catch {
    // Private windows and blocked storage fall through to new ids.
  }
  return saveIds({ conversationId: freshId(), userId: freshId(), ...(linked ? { mode: linked } : {}) });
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

/**
 * The demo chat (ADR-061): one conversation with the published bot, for customers on a phone first.
 * The bot's answers run the full width of the column; a reload shows the same conversation.
 */
export function App() {
  const [ids, setIds] = useState(loadIds);
  const [transcript, setTranscript] = useState<Transcript>(() => loadHistory(storage(), ids.conversationId));
  const busy = useRef(false);
  const last = useRef<Outgoing | undefined>(undefined);
  const composer = useRef<HTMLTextAreaElement>(null);

  /** The other kept conversations, read when a turn ends rather than on every streamed word. */
  const [past, setPast] = useState<ChatSummary[]>([]);
  const [pastOpen, setPastOpen] = useState(false);

  useEffect(() => {
    if (transcript.running) return;
    saveHistory(storage(), ids, transcript);
    setPast(listChats(storage()).filter((c) => c.conversationId !== ids.conversationId));
  }, [transcript, ids]);

  const run = useCallback(
    async (message: Outgoing, echo = true) => {
      if (busy.current) return;
      busy.current = true;
      last.current = message;
      warmPictures();
      setTranscript((t) => {
        const shown = echo
          ? message.type === "text"
            ? userMessage(t, message.text)
            : userPostback(t, message.value, message.label)
          : { ...t, items: t.items.filter((i) => i.kind !== "problem" && i.kind !== "error") };
        return startTurn(shown, performance.now());
      });
      // The turn the stream belongs to, and whether it ended: a dropped stream is followed, not failed.
      let turnId: string | undefined;
      let ended = false;
      const onEvent = (event: BridgeEvent) => {
        if (event.turnId) turnId = event.turnId;
        if (event.type === "turn.completed") ended = true;
        const now = performance.now();
        setTranscript((t) => applyEvent(t, event, now));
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
    // The conversation is kept: it stays in the list of past conversations.
    last.current = undefined;
    setIds(saveIds({ conversationId: freshId(), userId: freshId(), ...(ids.mode ? { mode: ids.mode } : {}) }));
    setTranscript(emptyTranscript());
    setReplyTo(undefined);
  };
  /** A new conversation in the chosen mode; `undefined` goes back to the choice. */
  const chooseMode = (mode: Mode | undefined) => {
    if (busy.current) return;
    last.current = undefined;
    setIds(saveIds({ conversationId: freshId(), userId: freshId(), ...(mode ? { mode } : {}) }));
    setTranscript(emptyTranscript());
    setReplyTo(undefined);
  };
  const [replyTo, setReplyTo] = useState<string | undefined>(undefined);
  /** Opens a kept conversation where it was left: same ids, so the bot carries on with it. */
  const openChat = (chat: ChatSummary) => {
    if (busy.current) return;
    last.current = undefined;
    setIds(
      saveIds({
        conversationId: chat.conversationId,
        userId: chat.userId,
        ...(chat.mode ? { mode: chat.mode } : {}),
      }),
    );
    setTranscript(loadHistory(storage(), chat.conversationId));
    setReplyTo(undefined);
    setPastOpen(false);
  };
  const forget = (chat: ChatSummary) => {
    forgetChat(storage(), chat.conversationId);
    setPast((list) => list.filter((c) => c.conversationId !== chat.conversationId));
  };
  const sendText = (text: string) => {
    const quoted = replyTo;
    setReplyTo(undefined);
    void run({ type: "text", text: quoted ? quoteFor(quoted, text) : text });
  };
  const shownTitle = ids.mode === "admin" ? TEAM : MAJED;
  useEffect(() => {
    document.title = PAGE_TITLE[ids.mode ?? "none"];
  }, [ids.mode]);
  const botName = ids.mode === "admin" ? "المساعد" : MAJED;
  const retry = last.current ? () => void run(last.current as Outgoing, false) : undefined;

  const send = (action: Parameters<NonNullable<Parameters<typeof MessageBubble>[0]["onAction"]>>[0]) =>
    void run(
      action.type === "say"
        ? { type: "text", text: action.text }
        : { type: "postback", value: action.value, label: action.label },
    );

  /** Quotes an answer in the message box and opens the keyboard, inside the same tap (iOS needs that). */
  const reply = (text: string) => {
    setReplyTo(text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS)}…` : text);
    composer.current?.focus();
  };

  // Each answer in reading order: its picture first, its question and buttons last.
  const ordered = orderAnswers(transcript.items);
  const items = ordered.flatMap((entry, i) => {
    const before = shownBefore(ordered, i);
    const next = ordered.slice(i + 1).find((e) => e.kind !== "footer");
    // Only the newest entry offers a retry: an older one would resend whatever was sent last.
    // The turn's footer entry is never shown, so it does not count as newer.
    const latest = !transcript.running && next === undefined;
    // Copy and reply sit once under a whole answer, and take all of it; not while it is being written.
    const endsAnswer = isBot(entry) && !isBot(next) && !(transcript.running && next === undefined);
    const node = renderEntry({
      entry,
      before,
      after: ordered.slice(i + 1).find((e) => e.kind === "message"),
      running: transcript.running,
      onAction: send,
      onRetry: latest ? retry : undefined,
      onRestart: restart,
      onReply: reply,
      answer: endsAnswer ? answerText(answerAt(ordered, i)) : undefined,
    });
    if (node === null) return [];
    const side =
      entry.kind === "message" && entry.direction === "in"
        ? ("user" as const)
        : entry.kind === "message" || entry.kind === "partial"
          ? ("bot" as const)
          : ("system" as const);
    return [
      {
        key: renderKey(entry),
        side,
        node: isBot(entry) ? (
          <BotTurn first={!isBot(before)} name={botName} mode={ids.mode}>
            {node}
          </BotTurn>
        ) : (
          node
        ),
      },
    ];
  });
  const waiting = transcript.running && !answered(transcript.items);

  return (
    <div className="demo-chat flex h-full flex-col bg-canvas">
      <header className="demo-safe-top shrink-0 border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-chat-column items-center gap-3 px-4 py-3 sm:px-6">
          <Avatar mode={ids.mode} size="md" online />
          <div className="flex min-w-0 flex-1 flex-col">
            <h1 dir="auto" className="truncate text-title font-semibold text-primary">
              {shownTitle}
            </h1>
            <p className="truncate text-small text-secondary">
              {transcript.running
                ? waitingWords(transcript.activity, ids.mode)
                : ids.mode === "admin"
                  ? "الأرقام والإعلانات والمبيعات"
                  : "مستشار تعليمي · إنجوسوفت"}
            </p>
          </div>
          {past.length > 0 ? (
            <HeaderButton onClick={() => setPastOpen(true)} disabled={transcript.running} label="المحادثات السابقة">
              <History className="size-icon-lg" strokeWidth={1.75} aria-hidden="true" />
            </HeaderButton>
          ) : null}
          {ids.mode ? (
            <HeaderButton onClick={() => chooseMode(undefined)} disabled={transcript.running} label="تغيير الوضع">
              <ArrowLeftRight className="size-icon-lg" strokeWidth={1.75} aria-hidden="true" />
            </HeaderButton>
          ) : null}
          <HeaderButton onClick={restart} disabled={transcript.running} label="محادثة جديدة">
            <SquarePen className="size-icon-lg" strokeWidth={1.75} aria-hidden="true" />
          </HeaderButton>
        </div>
      </header>
      <PastChats
        open={pastOpen}
        onOpenChange={setPastOpen}
        chats={past}
        onOpen={openChat}
        onForget={forget}
        onNew={() => {
          setPastOpen(false);
          restart();
        }}
      />
      <main className="mx-auto flex min-h-0 w-full max-w-chat-column flex-1 flex-col">
        <TranscriptList
          label="المحادثة"
          newMessagesLabel="رسائل جديدة"
          items={items}
          footer={
            waiting ? (
              <BotTurn
                first={!isBot(shownBefore(transcript.items, transcript.items.length))}
                name={botName}
                mode={ids.mode}
              >
                <TypingIndicator label="يكتب…" words={waitingWords(transcript.activity, ids.mode)} />
              </BotTurn>
            ) : null
          }
          empty={
            ids.mode ? (
              <Welcome title={shownTitle} mode={ids.mode} onPick={(text) => void run({ type: "text", text })} />
            ) : (
              <ModePicker onPick={chooseMode} />
            )
          }
        />
      </main>
      {ids.mode ? (
        <ChatComposer
          onSend={sendText}
          busy={transcript.running}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(undefined)}
          inputRef={composer}
        />
      ) : null}
    </div>
  );
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a conversation was last used: the time today, "أمس", or the date. */
function lastUsed(at: number, now: number = Date.now()): string {
  const day = (ms: number) => new Date(ms).toDateString();
  const time = new Intl.DateTimeFormat("ar-EG", { hour: "numeric", minute: "2-digit" }).format(at);
  if (day(at) === day(now)) return `اليوم ${time}`;
  if (day(at) === day(now - DAY_MS)) return `أمس ${time}`;
  return new Intl.DateTimeFormat("ar-EG", { day: "numeric", month: "long" }).format(at);
}

/**
 * The visitor's earlier conversations, kept on their phone: open one to carry on where it was left,
 * or forget it. The current conversation is not listed; it is the one on the screen.
 */
function PastChats({
  open,
  onOpenChange,
  chats,
  onOpen,
  onForget,
  onNew,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chats: readonly ChatSummary[];
  onOpen: (chat: ChatSummary) => void;
  onForget: (chat: ChatSummary) => void;
  onNew: () => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="المحادثات السابقة">
      <div className="flex flex-col gap-4 p-4">
        <NoticeButton
          onClick={onNew}
          icon={<SquarePen className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />}
        >
          محادثة جديدة
        </NoticeButton>
        {chats.length === 0 ? (
          <p className="text-body text-secondary">لا توجد محادثات سابقة على هذا الجهاز.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline">
            {chats.map((c) => (
              <li key={c.conversationId} className="flex items-center gap-2 pe-2">
                <button
                  type="button"
                  onClick={() => onOpen(c)}
                  className="flex min-w-0 flex-1 flex-col items-start gap-1 px-4 py-3 text-start wk-press hover:bg-subtle"
                >
                  <span dir="auto" className="w-full truncate text-body font-medium text-primary">
                    {c.title || "محادثة"}
                  </span>
                  <span className="text-small text-secondary">
                    {c.mode === "admin" ? TEAM : MAJED} · {lastUsed(c.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onForget(c)}
                  aria-label="حذف المحادثة من هذا الجهاز"
                  title="حذف المحادثة من هذا الجهاز"
                  className="flex size-control shrink-0 items-center justify-center rounded-full text-tertiary wk-press hover:bg-subtle hover:text-primary"
                >
                  <Trash2 className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-small text-tertiary">تُحفظ المحادثات على هذا الجهاز فقط.</p>
      </div>
    </Sheet>
  );
}

/** A header button: an icon on a phone, the icon and its words on a wider screen. */
function HeaderButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-control-lg min-w-control-lg shrink-0 items-center justify-center gap-2 rounded-full px-3 text-body font-medium text-secondary wk-press hover:bg-subtle hover:text-primary disabled:text-tertiary"
    >
      {children}
      <span className="demo-wide-only">{label}</span>
    </button>
  );
}

/**
 * Who answers: Majed's portrait for customers, a chart tile for the team. `online` adds the green
 * dot of a colleague who is there now.
 */
function Avatar({
  mode,
  size,
  online = false,
}: {
  mode: Mode | undefined;
  size: "sm" | "md" | "xl";
  online?: boolean;
}) {
  const box = { sm: "size-tile", md: "size-avatar", xl: "size-avatar-xl" }[size];
  return (
    <span aria-hidden="true" className={`relative flex shrink-0 ${box}`}>
      {mode === "admin" ? (
        <span className="flex size-full items-center justify-center rounded-full bg-accent text-on-accent">
          <ChartColumn className={size === "xl" ? "size-icon-lg" : "size-icon"} strokeWidth={1.75} />
        </span>
      ) : (
        <img
          src={majedUrl}
          alt=""
          className={`size-full rounded-full border border-hairline bg-accent-subtle object-cover object-top ${
            size === "xl" ? "border-4 border-surface outline-2 outline-accent-border" : ""
          }`}
        />
      )}
      {online ? (
        <span className="absolute bottom-0 end-0 size-3 rounded-full border-2 border-surface bg-success" />
      ) : null}
    </span>
  );
}

/** A run of bot output: the first item names the assistant; the answers take the whole column. */
function BotTurn({
  first,
  name,
  mode,
  children,
}: {
  first: boolean;
  name: string;
  mode: Mode | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      {first ? (
        <span className="flex items-center gap-2 text-small font-semibold text-primary">
          <Avatar mode={mode} size="sm" />
          {name}
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** The first screen: who is talking, as two plain choices. */
function ModePicker({ onPick }: { onPick: (mode: Mode) => void }) {
  const choice = (mode: Mode, icon: ReactNode, heading: string, body: string) => (
    <button
      type="button"
      onClick={() => onPick(mode)}
      className="flex w-full items-center gap-4 rounded-xl border border-hairline bg-surface px-5 py-5 text-start wk-press hover:border-accent-border"
    >
      {icon}
      <span className="flex flex-1 flex-col gap-1">
        <span className="text-content font-semibold text-primary">{heading}</span>
        <span className="text-small text-secondary">{body}</span>
      </span>
      <ArrowUpLeft className="size-icon shrink-0 text-accent-text" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
  return (
    <div className="flex flex-col gap-8 px-2 py-10">
      <div className="flex flex-col items-center gap-5 text-center">
        <Avatar mode="customer" size="xl" />
        <div className="flex flex-col gap-2">
          <p className="text-heading font-semibold text-primary">أهلاً بيك في إنجوسوفت</p>
          <p className="text-content text-secondary">اختار هتتكلم بصفتك إيه.</p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {choice(
          "customer",
          <Avatar mode="customer" size="md" />,
          "أنا عميل",
          "اسأل ماجد عن الكورسات والمسارات والباقات والأسعار.",
        )}
        {choice(
          "admin",
          <Avatar mode="admin" size="md" />,
          "فريق إنجوسوفت",
          "الأرقام والإعلانات والمبيعات والفريق من داخل الداشبورد.",
        )}
      </div>
    </div>
  );
}

function Welcome({ title, mode, onPick }: { title: string; mode: Mode; onPick: (text: string) => void }) {
  return (
    <div className="flex flex-col gap-8 px-2 py-10">
      <div className="flex flex-col items-center gap-5 text-center">
        <Avatar mode={mode} size="xl" />
        <div className="flex flex-col gap-2">
          <p dir="auto" className="text-heading font-semibold text-primary">
            {mode === "customer" ? `أهلاً، أنا ${title}` : title}
          </p>
          <p className="mx-auto max-w-picker text-content text-secondary">
            {mode === "customer"
              ? "مستشارك التعليمي في إنجوسوفت. أساعدك توصل للكورس أو المسار المناسب ليك، بأسعاره وأقرب دفعاته."
              : "اسأل عن الإيراد والصرف والإعلانات والليدز والسيلز، وهديك الأرقام واقتراحاتي."}
          </p>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-small font-semibold text-secondary">ابدأ بسؤال</p>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {SUGGESTIONS[mode].map(({ text, icon: Icon }) => (
            <li key={text} className="flex">
              <button
                type="button"
                onClick={() => onPick(text)}
                className="flex w-full items-center gap-3 rounded-xl border border-hairline bg-surface p-4 text-start text-body text-primary wk-press hover:border-accent-border sm:flex-col sm:items-start"
              >
                <span className="flex size-tile shrink-0 items-center justify-center rounded-lg bg-accent-subtle text-accent-text">
                  <Icon className="size-icon" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span dir="auto" className="flex-1 font-medium">
                  {text}
                </span>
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
function ChatComposer({
  onSend,
  busy,
  replyTo,
  onCancelReply,
  inputRef: ref,
}: {
  onSend: (text: string) => void;
  busy: boolean;
  replyTo: string | undefined;
  onCancelReply: () => void;
  /** The box itself, so replying to an answer can put the cursor in it. */
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [text, setText] = useState("");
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
    <form onSubmit={onSubmit} className="demo-safe-bottom shrink-0 bg-canvas px-4 pt-2 sm:px-6">
      {replyTo ? (
        <div className="mx-auto mb-2 flex max-w-chat-column items-start gap-3 rounded-lg border border-hairline bg-subtle px-4 py-2">
          <Reply className="mt-1 size-icon-sm shrink-0 text-accent-text" strokeWidth={1.75} aria-hidden="true" />
          <p dir="auto" className="line-clamp-2 flex-1 text-small text-secondary">
            {replyTo}
          </p>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label="إلغاء الرد"
            title="إلغاء الرد"
            className="flex size-tile-sm shrink-0 items-center justify-center rounded-full text-tertiary wk-press hover:bg-muted"
          >
            <X className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <div className="mx-auto flex max-w-chat-column items-end gap-2 rounded-xl border border-hairline bg-surface p-2 focus-within:border-accent">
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
      <p className="mx-auto max-w-chat-column py-2 text-center text-micro text-tertiary">
        قد يخطئ المساعد أحيانًا، فتحقّق من المعلومات المهمة.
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

/** The value of the option the visitor tapped, when the next message is that tap. */
function pickedValue(next: TranscriptEntry | undefined): string | undefined {
  if (next?.kind !== "message" || next.direction !== "in") return undefined;
  const p = next.payload as { type: string; value?: string; text?: string };
  return p.type === "postback" ? p.value : p.text;
}

function answered(items: readonly TranscriptEntry[]): boolean {
  const last = items.at(-1);
  return last !== undefined && !(last.kind === "message" && last.direction === "in");
}

/** One transcript entry as the visitor sees it; `null` when it is better left out. */
function renderEntry({
  entry,
  before,
  after,
  running,
  answer,
  onAction,
  onRetry,
  onRestart,
  onReply,
}: {
  entry: TranscriptEntry;
  before: TranscriptEntry | undefined;
  /** The next message: for a choice, the visitor's answer, so the picked option stays marked. */
  after: TranscriptEntry | undefined;
  /** While a reply is still being written its buttons wait; they work the moment it is done. */
  running: boolean;
  /** On the last message of an answer: the words of the whole answer, for copy and reply. */
  answer: string | undefined;
  onReply: (text: string) => void;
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
    case "message": {
      const bubble = (
        <MessageBubble
          variant="chat"
          direction={entry.direction}
          payload={entry.payload}
          // Sources are for builders (the trace keeps them); on the customer page the numbered
          // chips under an answer read as unexplained buttons.
          citations={[]}
          onAction={onAction}
          disabled={!entry.live || running}
          picked={pickedValue(after)}
        />
      );
      // Copy and reply belong under the bot's answers; the visitor's own words need neither. A bot
      // message keeps the same wrapper with or without them, so the bubble that streamed it stays
      // mounted and finishes its reveal (ADR-091).
      if (entry.direction === "in") return bubble;
      return (
        <div className="flex flex-col gap-1">
          {bubble}
          {answer ? <MessageTools text={answer} onReply={() => onReply(answer)} /> : null}
        </div>
      );
    }
    case "partial":
      // Text still being written (ADR-062), or a picture whose line is done (ADR-070), so it loads
      // while the rest is written; the final message replaces it. It ends an answer only while the
      // answer is being written, when copy and reply wait.
      return (
        <div className="flex flex-col gap-1">
          <MessageBubble
            variant="chat"
            direction="out"
            payload={partialPayload(entry)}
            citations={[]}
            disabled
            streaming
          />
        </div>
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
      // How long the visitor waited, measured in this browser; a restored or followed turn has none.
      return entry.waited ? <WaitedFor waited={entry.waited} /> : null;
  }
}

/**
 * What the bot is doing, in words, while the visitor waits (ADR-067). Before the server says, the
 * turn is in its first model call, so "thinking" is what is true.
 */
function waitingWords(activity: TypingActivity | undefined, mode: Mode | undefined): string {
  if (activity === "looking_up") return mode === "admin" ? "يجمع البيانات…" : "يراجع الدورات…";
  return "يفكّر…";
}

const seconds = (ms: number) =>
  `${(ms / 1000).toLocaleString("ar-EG", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ث`;

/** Under a reply: when its first words came and when it was complete, counted from sending. */
function WaitedFor({ waited }: { waited: { firstMs?: number; totalMs: number } }) {
  const first = waited.firstMs;
  return (
    <p dir="rtl" className="flex items-center gap-2 px-1 text-micro text-tertiary tabular-nums">
      <Timer className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
      {first !== undefined && waited.totalMs - first >= 500 ? (
        <span>
          بدأ الرد بعد {seconds(first)} · اكتمل في {seconds(waited.totalMs)}
        </span>
      ) : (
        <span>ردّ في {seconds(waited.totalMs)}</span>
      )}
    </p>
  );
}

/** Copy and reply under a message. Copy says it worked for a moment; reply quotes it in the box. */
function MessageTools({ text, onReply }: { text: string; onReply: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    const ok = await copyText(text);
    setCopied(ok ? "yes" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(undefined), 2000);
  };
  const tool =
    // Phone-sized: the old compact buttons were easy to miss with a thumb.
    "inline-flex h-control items-center gap-1 rounded-full px-3 text-small text-tertiary wk-press hover:bg-subtle hover:text-secondary";
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => void copy()} className={tool} aria-label="نسخ الرسالة" title="نسخ الرسالة">
        {copied === "yes" ? (
          <Check className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Copy className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
        )}
        <span aria-live="polite">{copied === "yes" ? "اتنسخت" : copied === "failed" ? "تعذّر النسخ" : "نسخ"}</span>
      </button>
      <button type="button" onClick={onReply} className={tool} aria-label="رد على الرسالة" title="رد على الرسالة">
        <Reply className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
        رد
      </button>
    </div>
  );
}
