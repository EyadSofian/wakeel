import type { BotMessagePayload, Citation, Option, UserMessagePayload } from "@wakeel/contracts/browser";
import {
  Award,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  type LucideIcon,
  MapPin,
  MousePointerClick,
  PlayCircle,
  Radio,
  Tag,
  Users,
} from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { Button } from "../components/Button";
import { Select } from "../components/Field";
import { useMotionTokens } from "../use-motion-tokens";
import { Markdown } from "./Markdown";
import { QuickReplies } from "./QuickReplies";
import { useRevealedText, withoutOpenMarks } from "./use-revealed-text";

/** What a builder did with an interactive message: picked an option, or a card's "say" action. */
export type BubbleAction = { type: "postback"; value: string; label: string } | { type: "say"; text: string };

export interface MessageBubbleProps {
  direction: "in" | "out";
  payload: BotMessagePayload | UserMessagePayload;
  citations?: readonly Citation[];
  /** Interactive parts (buttons, dropdowns, card actions) call this; absent or `disabled` = read-only. */
  onAction?: (action: BubbleAction) => void;
  /** Buttons of an earlier turn stay visible but cannot be used again. */
  disabled?: boolean;
  /**
   * `studio` boxes both sides (the emulator). `chat` is the customer-facing page (ADR-061): the bot's
   * text runs the full column width unboxed, so tables and long answers fit a phone, and only the
   * user's messages sit in bubbles.
   */
  variant?: "studio" | "chat";
  /** For a choice the user already answered: the value they picked, kept marked. */
  picked?: string | undefined;
  /**
   * The text is still being written (ADR-091): it is revealed as a steady flow. Keep the bubble
   * mounted when the final message replaces the partial, and the reveal finishes instead of jumping.
   */
  streaming?: boolean;
}

const Look = createContext<"studio" | "chat">("studio");

/**
 * One message in a transcript (design system §4 Conversation, §5.3). The user's bubbles sit on the
 * end side, the bot's on the start side; text inside follows its own first strong character
 * (`dir="auto"`, §7), so Arabic in an English Studio still reads right to left.
 */
export function MessageBubble({
  direction,
  payload,
  citations = [],
  onAction,
  disabled,
  variant = "studio",
  picked,
  streaming = false,
}: MessageBubbleProps) {
  const user = direction === "in";
  const act = disabled ? undefined : onAction;
  return (
    <Look.Provider value={variant}>
      <div className={`flex w-full flex-col gap-3 ${user ? "items-end" : "items-start"}`}>
        <Body
          payload={payload}
          user={user}
          onAction={act}
          disabled={disabled === true}
          picked={picked}
          streaming={streaming}
        />
        {citations.length > 0 ? <Citations citations={citations} /> : null}
      </div>
    </Look.Provider>
  );
}

/** A failed picture is asked for once more, on a fresh request (`retry` is a query parameter). */
export function retryUrl(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set("retry", "1");
    return u.toString();
  } catch {
    return url;
  }
}

/**
 * A picture the bot sent. In the chat it loads at once, not when scrolled near: the newest answer
 * is where the reader is, and its picture may sit just above the fold. Until it arrives it keeps
 * the `waiting` height on a quiet background, so the text under it does not jump far when it
 * comes. A picture that fails is asked for once more; a host that drops a connection (on
 * 2026-11-30 engosoft.com dropped about one in six) otherwise leaves an empty frame. A second
 * failure leaves the frame out.
 */
function Picture({
  url,
  alt,
  className,
  waiting,
  onFailed,
}: {
  url: string;
  alt: string;
  className: string;
  waiting?: string;
  /** Called once the picture has failed twice, so the caller can drop its frame. */
  onFailed?: () => void;
}) {
  const look = useContext(Look);
  const [state, setState] = useState<{ url: string; attempt: 0 | 1; status: "loading" | "loaded" | "failed" }>({
    url,
    attempt: 0,
    status: "loading",
  });
  // A new address starts over (a reused element, or a streamed picture replaced by its message).
  const current = state.url === url ? state : { url, attempt: 0 as const, status: "loading" as const };
  if (current.status === "failed") return null;
  return (
    <img
      src={current.attempt === 0 ? url : retryUrl(url)}
      alt={alt}
      loading={look === "chat" ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setState({ ...current, status: "loaded" })}
      onError={() => {
        setState({ ...current, ...(current.attempt === 0 ? { attempt: 1 } : { status: "failed" }) });
        if (current.attempt === 1) onFailed?.();
      }}
      className={`${className} ${current.status === "loading" && waiting ? waiting : ""}`}
    />
  );
}

const BUBBLE = {
  studio: {
    user: "max-w-4/5 rounded-lg bg-accent-subtle px-5 py-4 text-primary",
    bot: "max-w-4/5 rounded-lg border border-hairline bg-surface px-5 py-4 text-primary",
  },
  chat: {
    user: "max-w-4/5 rounded-xl rounded-se-xs bg-accent px-5 py-3 text-on-accent",
    bot: "w-full text-primary",
  },
} as const;

/**
 * Markdown text that may still be streaming (ADR-091). Every text message renders through this, so a
 * partial and the final message that replaces it are the same component and the reveal carries on.
 */
function StreamedMarkdown({ text, look, streaming }: { text: string; look: "studio" | "chat"; streaming: boolean }) {
  const shown = useRevealedText(text, streaming);
  const visible = shown.length < text.length ? withoutOpenMarks(shown) : shown;
  return <Markdown text={visible || "…"} look={look} />;
}

function Bubble({ user, children }: { user: boolean; children: ReactNode }) {
  const look = useContext(Look);
  return (
    <div dir="auto" className={`text-content ${BUBBLE[look][user ? "user" : "bot"]}`}>
      {children}
    </div>
  );
}

function Body({
  payload,
  user,
  onAction,
  disabled,
  picked,
  streaming,
}: {
  payload: BotMessagePayload | UserMessagePayload;
  user: boolean;
  onAction: ((a: BubbleAction) => void) | undefined;
  disabled: boolean;
  picked: string | undefined;
  streaming: boolean;
}) {
  const look = useContext(Look);
  const pick = (o: Option) => onAction?.({ type: "postback", value: o.value, label: o.label });
  switch (payload.type) {
    case "text":
      return (
        <Bubble user={user}>
          {payload.format === "plain" ? (
            <PlainText text={payload.text} />
          ) : (
            <StreamedMarkdown text={payload.text} look={look} streaming={streaming} />
          )}
        </Bubble>
      );
    case "postback":
      return (
        <Bubble user={user}>
          <span className="inline-flex items-center gap-2">
            <MousePointerClick
              className={`size-icon-sm shrink-0 ${look === "chat" && user ? "" : "text-secondary"}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span dir="auto">{payload.label ?? payload.value}</span>
          </span>
        </Bubble>
      );
    case "image":
      return (
        <figure className={`flex flex-col gap-2 ${look === "chat" ? "w-node max-w-full" : "max-w-4/5"}`}>
          <Picture
            url={payload.url}
            alt={payload.alt ?? ""}
            className={`max-h-picker-height w-full border border-hairline bg-subtle object-cover ${look === "chat" ? "rounded-xl" : "rounded-lg"}`}
            waiting="min-h-card-media"
          />
          {payload.caption ? (
            <figcaption dir="auto" className="text-small text-secondary">
              {payload.caption}
            </figcaption>
          ) : null}
        </figure>
      );
    case "file":
      return (
        <Bubble user={user}>
          <a
            href={payload.url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex items-center gap-4 text-primary hover:text-accent-text"
          >
            <FileText className="size-icon-lg shrink-0 text-secondary" strokeWidth={1.5} aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span dir="auto" className="truncate font-medium">
                {payload.name}
              </span>
              {payload.sizeBytes !== undefined || payload.mime ? (
                <span className="text-small text-secondary">
                  {[payload.mime, payload.sizeBytes !== undefined ? formatBytes(payload.sizeBytes) : undefined]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              ) : null}
            </span>
          </a>
        </Bubble>
      );
    case "location":
      return (
        <Bubble user={user}>
          <span className="flex items-start gap-4">
            <MapPin className="size-icon-lg shrink-0 text-secondary" strokeWidth={1.5} aria-hidden="true" />
            <span className="flex min-w-0 flex-col">
              <span dir="auto" className="font-medium">
                {payload.title ?? "Location"}
              </span>
              {payload.address ? (
                <span dir="auto" className="text-small text-secondary">
                  {payload.address}
                </span>
              ) : null}
              <span className="font-mono text-code-small text-tertiary" dir="ltr">
                {payload.latitude.toFixed(5)}, {payload.longitude.toFixed(5)}
              </span>
            </span>
          </span>
        </Bubble>
      );
    case "choice":
      return (
        <>
          <Bubble user={user}>
            <Markdown text={payload.text} look={look} />
          </Bubble>
          <QuickReplies
            options={payload.options}
            onPick={onAction ? pick : undefined}
            disabled={disabled}
            size={look === "chat" ? "lg" : "sm"}
            picked={picked}
          />
        </>
      );
    case "dropdown":
      return (
        <>
          <Bubble user={user}>
            <Markdown text={payload.text} look={look} />
          </Bubble>
          <Dropdown options={payload.options} placeholder={payload.placeholder} onPick={onAction ? pick : undefined} />
        </>
      );
    case "card":
      if (isPage(payload)) return <PageCards items={[payload]} />;
      return <CardView card={payload} onAction={onAction} />;
    case "carousel":
      if (payload.items.every(isPage)) return <PageCards items={payload.items} />;
      return <Carousel items={payload.items} onAction={onAction} />;
    case "custom":
      return (
        <Bubble user={user}>
          <span className="flex flex-col gap-2">
            <span className="text-small text-secondary">
              Custom message <span className="font-mono text-code-small text-primary">{payload.name}</span>
            </span>
            <pre dir="ltr" className="overflow-x-auto rounded-sm bg-subtle p-3 font-mono text-code-small">
              {JSON.stringify(payload.data, null, 2)}
            </pre>
          </span>
        </Bubble>
      );
  }
}

/** URLs in plain text are isolated as left-to-right runs, as in markdown, but stay plain text. */
const URL_IN_TEXT = /(https?:\/\/[^\s<>]+)/;

function PlainText({ text }: { text: string }) {
  return (
    <p className="whitespace-pre-wrap break-words">
      {text.split(URL_IN_TEXT).map((part, i) =>
        i % 2 === 1 ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: split parts are positional.
          <span key={i} dir="ltr" className="break-words">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function Dropdown({
  options,
  placeholder,
  onPick,
}: {
  options: readonly Option[];
  placeholder: string | undefined;
  onPick: ((o: Option) => void) | undefined;
}) {
  const [value, setValue] = useState("");
  const chosen = options.find((o) => o.value === value);
  return (
    <div className="flex max-w-4/5 items-center gap-3">
      <Select
        aria-label={placeholder ?? "Choose an option"}
        value={value}
        disabled={!onPick}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="" disabled>
          {placeholder ?? "Choose an option"}
        </option>
        {options.map((o) => (
          <option key={o.value} value={o.value} dir="auto">
            {o.label}
          </option>
        ))}
      </Select>
      <Button size="compact" disabled={!onPick || !chosen} onClick={() => chosen && onPick?.(chosen)}>
        Send
      </Button>
    </div>
  );
}

type CardData = {
  title: string;
  subtitle?: string | undefined;
  imageUrl?: string | undefined;
  actions: readonly { type: "postback" | "url" | "say"; label: string; value: string }[];
  source?: { kind: "kb_page"; documentId: string } | undefined;
};

/** A card the agent chose from a knowledge base page (ADR-093), not one a builder wrote. */
const isPage = (card: CardData) => card.source?.kind === "kb_page";
const isWebAddress = (value: string) => /^https?:\/\//i.test(value);
/** The direction of a text's first strong letter, as `dir="auto"` decides it for one element. */
export const textDirection = (text: string): "rtl" | "ltr" =>
  /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(/\p{L}/u.exec(text)?.[0] ?? "") ? "rtl" : "ltr";

/**
 * Page cards under an answer (ADR-093 §6): the page's picture, its title, one short line and its
 * site as the link. One card spans the column up to a node's width. Two or three wrap to whole
 * columns in the Studio, and swipe sideways on the chat page with the next one peeking in. The
 * whole card opens the page in a new tab.
 */
function PageCards({ items }: { items: readonly CardData[] }) {
  const look = useContext(Look);
  if (items.length === 1) {
    const [only] = items;
    return only ? (
      <div className="w-full max-w-node">
        <PageCard card={only} />
      </div>
    ) : null;
  }
  // The Studio's column is wide: the cards wrap to as many whole columns as fit, so none is cut off.
  if (look === "studio")
    return (
      <ul aria-label="Pages" className="flex w-full flex-wrap gap-3">
        {items.map((card) => (
          <li key={card.source?.documentId ?? card.title} className="w-node-compact max-w-full">
            <PageCard card={card} />
          </li>
        ))}
      </ul>
    );
  // On a phone a row that swipes, the next card always peeking in by the same share.
  return (
    <ul aria-label="Pages" className="wk-scroll-row flex w-full snap-x snap-mandatory gap-3 overflow-x-auto">
      {items.map((card) => (
        <li key={card.source?.documentId ?? card.title} className="w-3/5 max-w-node-compact shrink-0 snap-start">
          <PageCard card={card} />
        </li>
      ))}
    </ul>
  );
}

function PageCard({ card }: { card: CardData }) {
  // A picture that fails twice leaves a title card, with no empty frame where it was.
  const [pictureFailed, setPictureFailed] = useState(false);
  const link = card.actions.find((a) => a.type === "url" && isWebAddress(a.value));
  const frame = "flex h-full w-full flex-col overflow-hidden rounded-lg border border-hairline bg-surface text-start";
  const body = (
    <>
      {card.imageUrl && !pictureFailed ? (
        <div className="h-card-media w-full shrink-0 overflow-hidden border-b border-hairline bg-subtle">
          <Picture
            url={card.imageUrl}
            alt=""
            className="size-full object-cover"
            onFailed={() => setPictureFailed(true)}
          />
        </div>
      ) : null}
      {/* The card reads in its title's direction, so an Arabic title and its price line align together. */}
      <div dir={textDirection(card.title)} className="flex flex-1 flex-col gap-1 p-4">
        <h3 dir="auto" className="line-clamp-2 text-content font-semibold text-primary">
          {card.title}
        </h3>
        {card.subtitle ? (
          <p className="line-clamp-2 text-small text-secondary tabular-nums">
            {/* Its own direction inside the card's: "12,500 EGP · 2027-01-15" must not reorder in an Arabic card. */}
            <span dir="auto">{card.subtitle}</span>
          </p>
        ) : null}
        {link ? (
          <span className="mt-auto flex items-center gap-1 pt-2 text-small text-accent-text">
            <span dir="ltr" className="truncate">
              {link.label}
            </span>
            <ExternalLink className="size-icon-sm shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </>
  );
  if (!link) return <article className={frame}>{body}</article>;
  return (
    <a
      href={link.value}
      target="_blank"
      rel="noopener noreferrer nofollow"
      referrerPolicy="no-referrer"
      // The focus ring is drawn inside the card, over the picture: the scrolling row would clip an outer one.
      className={`${frame} relative wk-press wk-focus-inset hover:border-strong focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-accent`}
    >
      {body}
    </a>
  );
}

/** One "label: value" line of a card: a price, a duration. */
export type CardRow = {
  label: string;
  value: string;
  /** The price before a discount, when the line says "… instead of …". */
  was?: string;
  /** What follows " · " (the next cohort). */
  detail?: string;
};

/** How a price line names the price before its discount ("5,000 جنيه بدلاً من 10,000 جنيه"). */
const WAS = /\s+(?:بدلاً من|بدلا من|بدل|instead of|was)\s+/i;

/**
 * A card line reads as "label: value" (a price, a duration); a line after " · " is a detail under it
 * (the next cohort), and "… instead of …" names the price before a discount. When every line has a
 * label the card shows them as rows; otherwise as text.
 */
export function cardRows(subtitle: string): CardRow[] | undefined {
  const lines = subtitle
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = lines.map((line): CardRow | undefined => {
    const at = line.indexOf(":");
    if (at <= 0) return undefined;
    const [value = "", ...rest] = line.slice(at + 1).split(" · ");
    const [now = "", was] = value.split(WAS);
    return {
      label: line.slice(0, at).trim(),
      value: now.trim(),
      ...(was?.trim() ? { was: was.trim() } : {}),
      ...(rest.length > 0 ? { detail: rest.join(" · ").trim() } : {}),
    };
  });
  return rows.length > 0 && rows.every((r) => r !== undefined && r.value !== "") ? (rows as CardRow[]) : undefined;
}

/** The first number in a price ("12,000 جنيه" → 12000), or undefined when the line has none. */
const amount = (s: string): number | undefined => {
  const m = /\d[\d,٬.]*/.exec(s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))));
  if (!m) return undefined;
  const n = Number(m[0].replace(/[,٬]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** A currency the price cards write (tools/pilot/engosoft/course-cards.ts), Arabic or English. */
const CURRENCY = /جنيه|ريال|درهم|دولار|EGP|SAR|AED|USD|\$/i;

/**
 * A row is a price when its value has a number and a currency. "32 ساعة تدريبية" starts with a number
 * too; read as a price it was set large in a narrow column and ran over its own label (2026-11-30).
 */
export function isPriceRow(row: CardRow): boolean {
  return amount(row.value) !== undefined && CURRENCY.test(row.value);
}

/** The largest discount on the card, in whole percent, or undefined when nothing is discounted. */
export function cardDiscount(rows: readonly CardRow[]): number | undefined {
  let best = 0;
  for (const r of rows) {
    const now = amount(r.value);
    const was = r.was ? amount(r.was) : undefined;
    if (now !== undefined && was !== undefined && was > now) best = Math.max(best, Math.round((1 - now / was) * 100));
  }
  return best > 0 ? best : undefined;
}

/** An icon for a card row from its label (the exam, the duration, how a course is taken); a tag otherwise. */
function rowIcon(label: string): LucideIcon {
  if (/اختبار|شهادة|exam|certif/i.test(label)) return Award;
  if (/مدة|المدة|duration|hours/i.test(label)) return Clock;
  if (/مسج|record/i.test(label)) return PlayCircle;
  if (/حضور(?!\s*أونلاين)|حضوري|in.?person|classroom/i.test(label)) return Users;
  if (/أونلاين|اونلاين|مباشر|online|live/i.test(label)) return Radio;
  return Tag;
}

function CardView({ card, onAction }: { card: CardData; onAction: ((a: BubbleAction) => void) | undefined }) {
  const look = useContext(Look);
  const rows = card.subtitle ? cardRows(card.subtitle) : undefined;
  const discount = rows ? cardDiscount(rows) : undefined;
  const [primary, ...others] = card.actions;
  return (
    <article
      className={`flex flex-col overflow-hidden rounded-xl border border-hairline bg-surface ${
        look === "chat" ? "h-full w-full max-w-node" : "w-node max-w-full shadow-node"
      }`}
    >
      {card.imageUrl ? (
        <div className="relative h-card-media w-full overflow-hidden border-b border-hairline bg-subtle">
          <Picture url={card.imageUrl} alt="" className="size-full object-cover" />
          {discount ? (
            // On the end side: course pictures put their own labels at the start.
            <span className="absolute end-3 top-3 inline-flex h-control-sm items-center rounded-full bg-accent px-3 text-small font-semibold text-on-accent tabular-nums">
              <span dir="ltr">−{discount}%</span>
            </span>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-1 flex-col gap-4 p-5">
        <h3 dir="auto" className="line-clamp-2 text-content font-semibold text-primary">
          {card.title}
        </h3>
        {rows ? (
          <ul className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline">
            {rows.map((r) => {
              const Icon = rowIcon(r.label);
              const priced = isPriceRow(r);
              return (
                <li key={`${r.label}:${r.value}`} className="flex items-start gap-3 px-4 py-3">
                  <span className="mt-1 flex size-tile-sm shrink-0 items-center justify-center rounded-md bg-accent-subtle text-accent-text">
                    <Icon className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span dir="auto" className="text-small text-secondary">
                      {r.label}
                    </span>
                    {priced ? null : (
                      <span dir="auto" className="text-small text-primary">
                        {r.value}
                      </span>
                    )}
                    {r.detail ? (
                      <span dir="auto" className="inline-flex items-center gap-1 text-micro text-tertiary">
                        <CalendarDays className="size-icon-sm shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        {r.detail}
                      </span>
                    ) : null}
                  </span>
                  {priced ? (
                    <span className="flex shrink-0 flex-col items-end gap-1 text-end">
                      <span dir="auto" className="text-body font-semibold text-primary tabular-nums">
                        {r.value}
                      </span>
                      {r.was ? (
                        <s dir="auto" className="text-micro text-tertiary tabular-nums">
                          {r.was}
                        </s>
                      ) : null}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : card.subtitle ? (
          <p dir="auto" className="whitespace-pre-line text-small text-secondary">
            {card.subtitle}
          </p>
        ) : null}
        {primary ? (
          <div className="mt-auto flex flex-col gap-2">
            <CardButton action={primary} onAction={onAction} primary />
            {others.map((a) => (
              <CardButton key={`${a.type}:${a.value}`} action={a} onAction={onAction} />
            ))}
          </div>
        ) : null}
      </div>
    </article>
  );
}

/**
 * Several cards side by side. In the chat the next card peeks in, and a counter with previous and
 * next buttons says there are more; the buttons and the dots follow the reading direction.
 */
function Carousel({
  items,
  onAction,
}: {
  items: readonly CardData[];
  onAction: ((a: BubbleAction) => void) | undefined;
}) {
  const look = useContext(Look);
  const tokens = useMotionTokens();
  const track = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const root = track.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const cards = [...root.children];
    const seen = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target, e.intersectionRatio);
        let best = 0;
        let bestRatio = -1;
        cards.forEach((c, i) => {
          const r = seen.get(c) ?? 0;
          if (r > bestRatio + 0.01) {
            best = i;
            bestRatio = r;
          }
        });
        setActive(best);
      },
      { root, threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    for (const c of cards) observer.observe(c);
    return () => observer.disconnect();
  }, []);
  const go = (to: number) => {
    const card = track.current?.children[Math.max(0, Math.min(items.length - 1, to))];
    card?.scrollIntoView({ behavior: tokens.reduced ? "auto" : "smooth", block: "nearest", inline: "start" });
  };
  if (look !== "chat")
    return (
      <ul aria-label="Carousel" className="flex w-full snap-x snap-mandatory gap-4 overflow-x-auto pb-3">
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: carousel items are positional.
          <li key={i} className="w-node shrink-0 snap-start">
            <CardView card={item} onAction={onAction} />
          </li>
        ))}
      </ul>
    );
  const nav =
    "flex size-control shrink-0 items-center justify-center rounded-full border border-hairline bg-surface text-primary wk-press hover:bg-subtle disabled:text-tertiary disabled:hover:bg-surface";
  return (
    <div className="flex w-full flex-col gap-3">
      <ul
        ref={track}
        aria-label="Courses"
        className="wk-scroll-row flex w-full snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth"
      >
        {items.map((item, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: carousel items are positional.
          <li key={i} className="w-4/5 max-w-node shrink-0 snap-start" aria-current={i === active ? "true" : undefined}>
            <CardView card={item} onAction={onAction} />
          </li>
        ))}
      </ul>
      {items.length > 1 ? (
        <div className="flex items-center gap-3">
          <button
            type="button"
            className={nav}
            onClick={() => go(active - 1)}
            disabled={active === 0}
            aria-label="Previous"
          >
            <ChevronRight className="size-icon ltr:rotate-180" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <div className="flex flex-1 items-center justify-center gap-2" aria-hidden="true">
            {items.map((_, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: dots are positional.
                key={i}
                className={`h-2 rounded-full transition-all ${i === active ? "w-6 bg-accent" : "w-2 bg-strong"}`}
              />
            ))}
          </div>
          <span dir="ltr" className="text-small text-secondary tabular-nums" aria-live="polite">
            {active + 1} / {items.length}
          </span>
          <button
            type="button"
            className={nav}
            onClick={() => go(active + 1)}
            disabled={active === items.length - 1}
            aria-label="Next"
          >
            <ChevronLeft className="size-icon ltr:rotate-180" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function CardButton({
  action: a,
  onAction,
  primary = false,
}: {
  action: CardData["actions"][number];
  onAction: ((a: BubbleAction) => void) | undefined;
  primary?: boolean;
}) {
  const chat = useContext(Look) === "chat";
  const look = primary
    ? "bg-accent text-on-accent hover:bg-accent-hover"
    : "border border-hairline bg-surface text-primary hover:bg-subtle";
  // The chat's buttons are phone-sized; the Studio emulator keeps its compact ones.
  const size = chat ? "h-control-lg rounded-lg font-semibold" : "h-control rounded-full font-medium";
  const base = `flex items-center justify-center gap-2 px-5 text-body wk-press ${size} ${look}`;
  if (a.type === "url")
    return (
      <a href={a.value} target="_blank" rel="noopener noreferrer nofollow" className={base}>
        <span dir="auto">{a.label}</span>
        <ExternalLink className="size-icon-sm" strokeWidth={1.75} aria-hidden="true" />
      </a>
    );
  return (
    <button
      type="button"
      disabled={!onAction}
      onClick={() =>
        onAction?.(
          a.type === "say" ? { type: "say", text: a.value } : { type: "postback", value: a.value, label: a.label },
        )
      }
      className={`${base} disabled:bg-muted disabled:text-tertiary`}
    >
      <span dir="auto">{a.label}</span>
    </button>
  );
}

function Citations({ citations }: { citations: readonly Citation[] }) {
  return (
    <ol aria-label="Sources" className="flex max-w-4/5 flex-wrap gap-2">
      {citations.map((c) => (
        <li key={c.index}>
          <span
            title={c.title}
            className="inline-flex h-tile-sm items-center gap-2 rounded-full border border-hairline bg-surface px-3 text-micro text-secondary"
          >
            <span className="tabular-nums text-primary">{c.index}</span>
            <span dir="auto" className="max-w-tile-lg truncate">
              {c.title}
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
