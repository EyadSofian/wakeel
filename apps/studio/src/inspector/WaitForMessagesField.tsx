import { Select } from "@wakeel/ui";
import { useId } from "react";
import { useCanvas, useCanvasStore } from "../canvas/context";

/**
 * The bot's message coalescing window (architecture §4.3, `settings.coalesceWindowMs`): how long a
 * turn waits after a typed message for the next one, so "السلام عليكم" and "عايز كورس" sent a second
 * apart get one reply. Every typed message pays the wait before the bot starts; on 2026-11-30 Majed
 * spent 1.5 s of each reply here, and nowhere in the Studio showed or changed it.
 */
export const WAIT_CHOICES: readonly { ms: number; label: string }[] = [
  { ms: 0, label: "Don't wait: reply to each message" },
  { ms: 300, label: "0.3 seconds" },
  { ms: 500, label: "0.5 seconds" },
  { ms: 1000, label: "1 second" },
  { ms: 1500, label: "1.5 seconds" },
  { ms: 2000, label: "2 seconds" },
  { ms: 3000, label: "3 seconds" },
];

/** The choices to show: the fixed ones, plus the bot's current value when it is not one of them. */
export function waitChoices(current: number): readonly { ms: number; label: string }[] {
  if (WAIT_CHOICES.some((c) => c.ms === current)) return WAIT_CHOICES;
  return [...WAIT_CHOICES, { ms: current, label: `${current / 1000} seconds` }].sort((a, b) => a.ms - b.ms);
}

export function WaitForMessagesField() {
  const id = useId();
  const noteId = `${id}-note`;
  const store = useCanvasStore();
  const current = useCanvas((s) => s.manifest?.doc.settings.coalesceWindowMs);
  if (current === undefined) return null;
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="text-small font-medium text-primary">
        Wait for more messages
      </label>
      <Select
        id={id}
        aria-describedby={noteId}
        value={String(current)}
        onChange={(e) => {
          const ms = Number(e.target.value);
          store.getState().updateManifest((m) => ({ ...m, settings: { ...m.settings, coalesceWindowMs: ms } }));
        }}
      >
        {waitChoices(current).map((c) => (
          <option key={c.ms} value={String(c.ms)}>
            {c.label}
          </option>
        ))}
      </Select>
      <span id={noteId} className="text-small text-tertiary">
        After a typed message the bot waits this long for the next one, so messages sent together get one reply. Every
        reply starts this much later. Applies to the whole bot.
      </span>
    </div>
  );
}
