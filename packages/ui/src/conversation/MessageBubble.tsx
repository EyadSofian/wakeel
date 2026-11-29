import type { BotMessagePayload, Citation, Option, UserMessagePayload } from "@wakeel/contracts";
import { ExternalLink, FileText, MapPin, MousePointerClick } from "lucide-react";
import { createContext, type ReactNode, useContext, useState } from "react";
import { Button } from "../components/Button";
import { Select } from "../components/Field";
import { Markdown } from "./Markdown";
import { QuickReplies } from "./QuickReplies";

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
}: MessageBubbleProps) {
  const user = direction === "in";
  const act = disabled ? undefined : onAction;
  return (
    <Look.Provider value={variant}>
      <div className={`flex w-full flex-col gap-3 ${user ? "items-end" : "items-start"}`}>
        <Body payload={payload} user={user} onAction={act} disabled={disabled === true} />
        {citations.length > 0 ? <Citations citations={citations} /> : null}
      </div>
    </Look.Provider>
  );
}

const BUBBLE = {
  studio: {
    user: "max-w-4/5 rounded-lg bg-accent-subtle px-5 py-4 text-primary",
    bot: "max-w-4/5 rounded-lg border border-hairline bg-surface px-5 py-4 text-primary",
  },
  chat: {
    user: "max-w-4/5 rounded-xl rounded-se-xs bg-accent-subtle px-6 py-4 text-primary",
    bot: "w-full text-primary",
  },
} as const;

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
}: {
  payload: BotMessagePayload | UserMessagePayload;
  user: boolean;
  onAction: ((a: BubbleAction) => void) | undefined;
  disabled: boolean;
}) {
  const look = useContext(Look);
  const pick = (o: Option) => onAction?.({ type: "postback", value: o.value, label: o.label });
  switch (payload.type) {
    case "text":
      return (
        <Bubble user={user}>
          {payload.format === "plain" ? <PlainText text={payload.text} /> : <Markdown text={payload.text} />}
        </Bubble>
      );
    case "postback":
      return (
        <Bubble user={user}>
          <span className="inline-flex items-center gap-2">
            <MousePointerClick className="size-icon-sm shrink-0 text-secondary" strokeWidth={1.75} aria-hidden="true" />
            <span dir="auto">{payload.label ?? payload.value}</span>
          </span>
        </Bubble>
      );
    case "image":
      return (
        <figure className="flex max-w-4/5 flex-col gap-2">
          <img
            src={payload.url}
            alt={payload.alt ?? ""}
            loading="lazy"
            className="max-h-picker-height w-full rounded-lg border border-hairline bg-subtle object-cover"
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
            <Markdown text={payload.text} />
          </Bubble>
          <QuickReplies
            options={payload.options}
            onPick={onAction ? pick : undefined}
            disabled={disabled}
            size={look === "chat" ? "lg" : "sm"}
          />
        </>
      );
    case "dropdown":
      return (
        <>
          <Bubble user={user}>
            <Markdown text={payload.text} />
          </Bubble>
          <Dropdown options={payload.options} placeholder={payload.placeholder} onPick={onAction ? pick : undefined} />
        </>
      );
    case "card":
      return <CardView card={payload} onAction={onAction} />;
    case "carousel":
      return (
        <ul aria-label="Carousel" className="flex w-full snap-x snap-mandatory gap-4 overflow-x-auto pb-3">
          {payload.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: carousel items are positional.
            <li key={i} className="w-node shrink-0 snap-start">
              <CardView card={item} onAction={onAction} />
            </li>
          ))}
        </ul>
      );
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
};

/**
 * A card line reads as "label: value" (a price, a duration); a line after " · " is a detail under it
 * (the next cohort). When every line has a label the card shows them as rows; otherwise as text.
 */
function cardRows(subtitle: string): { label: string; value: string; detail?: string }[] | undefined {
  const lines = subtitle
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = lines.map((line) => {
    const at = line.indexOf(":");
    if (at <= 0) return undefined;
    const [value, ...rest] = line.slice(at + 1).split(" · ");
    return {
      label: line.slice(0, at).trim(),
      value: (value ?? "").trim(),
      ...(rest.length > 0 ? { detail: rest.join(" · ").trim() } : {}),
    };
  });
  return rows.length > 0 && rows.every((r) => r !== undefined && r.value !== "")
    ? (rows as { label: string; value: string; detail?: string }[])
    : undefined;
}

function CardView({ card, onAction }: { card: CardData; onAction: ((a: BubbleAction) => void) | undefined }) {
  const rows = card.subtitle ? cardRows(card.subtitle) : undefined;
  const [primary, ...others] = card.actions;
  return (
    <article className="flex w-node max-w-full flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-node">
      {card.imageUrl ? (
        <div className="h-card-media w-full overflow-hidden bg-subtle">
          <img
            src={card.imageUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="size-full object-cover"
          />
        </div>
      ) : null}
      <div className="flex flex-col gap-3 p-5">
        <h3 dir="auto" className="text-body font-medium text-primary">
          {card.title}
        </h3>
        {rows ? (
          <ul className="flex flex-col gap-2">
            {rows.map((r) => (
              <li key={`${r.label}:${r.value}`} className="flex flex-col gap-1 rounded-md bg-subtle px-4 py-3">
                <span className="flex items-baseline justify-between gap-3">
                  <span dir="auto" className="text-small text-secondary">
                    {r.label}
                  </span>
                  <span dir="auto" className="text-body font-medium text-primary tabular-nums">
                    {r.value}
                  </span>
                </span>
                {r.detail ? (
                  <span dir="auto" className="text-micro text-tertiary">
                    {r.detail}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : card.subtitle ? (
          <p dir="auto" className="whitespace-pre-line text-small text-secondary">
            {card.subtitle}
          </p>
        ) : null}
        {primary ? (
          <div className="flex flex-col gap-2 pt-1">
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

function CardButton({
  action: a,
  onAction,
  primary = false,
}: {
  action: CardData["actions"][number];
  onAction: ((a: BubbleAction) => void) | undefined;
  primary?: boolean;
}) {
  const look = primary
    ? "bg-accent text-on-accent hover:bg-accent-hover"
    : "border border-hairline bg-surface text-primary hover:bg-subtle";
  const base = `flex h-control items-center justify-center gap-2 rounded-full px-5 text-body font-medium wk-press ${look}`;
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
