import { ArrowUp, CornerDownLeft } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useRef, useState } from "react";

/**
 * The message box (§5.3). `Enter` sends and `Shift+Enter` adds a line; the box clears at once on
 * send. Text direction follows what is typed (`dir="auto"`), so Arabic starts on the right.
 */
export function Composer({
  onSend,
  disabled = false,
  placeholder = "Message…",
  label = "Message",
  sendLabel = "Send",
  sendHint = "Send (Enter)",
  variant = "docked",
}: {
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  label?: string;
  /** The send button's name and its tooltip, in the app's language. */
  sendLabel?: string;
  sendHint?: string;
  /** `docked` sits under the transcript (Studio); `floating` is a glass pill over it (demo page, ADR-033). */
  variant?: "docked" | "floating";
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);
  const send = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value);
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
  if (variant === "floating")
    return (
      <form onSubmit={onSubmit} className="px-4 pb-5 pt-2">
        <div className="mx-auto flex max-w-chat-column items-end gap-2 rounded-xl border border-hairline p-2 wk-glass focus-within:border-accent-border">
          <textarea
            ref={ref}
            aria-label={label}
            dir="auto"
            rows={1}
            value={text}
            placeholder={placeholder}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            className="max-h-tile-lg min-h-control flex-1 resize-none bg-transparent px-3 py-3 text-content text-primary placeholder:text-tertiary wk-focus-underline field-sizing-content"
          />
          <button
            type="submit"
            aria-label={sendLabel}
            title={sendHint}
            disabled={disabled || text.trim() === ""}
            className="flex size-control shrink-0 items-center justify-center rounded-full bg-accent text-on-accent wk-press hover:bg-accent-hover disabled:bg-muted disabled:text-tertiary"
          >
            <ArrowUp className="size-icon" strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </form>
    );
  return (
    <form onSubmit={onSubmit} className="flex items-end gap-3 border-t border-hairline bg-surface px-5 py-4">
      <textarea
        ref={ref}
        aria-label={label}
        dir="auto"
        rows={1}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        className="max-h-tile-lg min-h-control flex-1 resize-none rounded-sm border border-hairline bg-surface px-4 py-3 text-content text-primary placeholder:text-tertiary focus-visible:border-accent-border focus-visible:outline-none field-sizing-content"
      />
      <button
        type="submit"
        aria-label={sendLabel}
        title={sendHint}
        disabled={disabled || text.trim() === ""}
        className="flex size-control shrink-0 items-center justify-center rounded-sm bg-accent text-on-accent hover:bg-accent-hover disabled:bg-muted disabled:text-tertiary"
      >
        <CornerDownLeft className="size-icon" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </form>
  );
}
