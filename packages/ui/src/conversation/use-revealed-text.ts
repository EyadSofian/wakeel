import { useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { TextReveal } from "./reveal";

/**
 * The part of a streamed message to show now (ADR-091). While `streaming`, or after it was, the text
 * is revealed on animation frames by `TextReveal`; once the stream ends the rest is shown within the
 * lag token and the loop stops. A message that never streamed (history, a final message that
 * arrived whole) is returned as it is. With reduced motion the text is shown as it arrives.
 *
 * Keep the component that calls this mounted from the partial to the final message (the transcript
 * gives both the same `streamKey`), so the reveal carries on instead of starting over.
 */
export function useRevealedText(text: string, streaming: boolean): string {
  const reduced = useReducedMotion() === true;
  const reveal = useRef<TextReveal | null>(null);
  if (streaming && !reduced) reveal.current ??= new TextReveal();
  const active = reveal.current !== null && !reduced;
  const [shown, setShown] = useState(0);

  // Before paint, so a bubble that just appeared already shows its first piece.
  useLayoutEffect(() => {
    const r = reveal.current;
    if (!r || reduced) return;
    const now = performance.now();
    r.target(text, now, streaming);
    setShown(r.tick(now));
    let frame = 0;
    const loop = (now: number) => {
      setShown(r.tick(now));
      if (!r.done) frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [text, streaming, reduced]);

  if (!active) return text;
  // Between a new text and the next frame, show no more than what still matches it.
  const r = reveal.current as TextReveal;
  const upTo = r.text === text ? shown : Math.min(shown, commonPrefix(r.text, text));
  return text.slice(0, upTo);
}

function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/**
 * Text being revealed may stop inside `**bold**` or `` `code` ``: without the closing marker the
 * opening one would show as asterisks until the rest arrives. Drop an unclosed trailing marker; the
 * words after it show plain for a moment, then take their style.
 */
export function withoutOpenMarks(text: string): string {
  let out = text;
  for (const mark of ["**", "`"]) {
    const count = out.split(mark).length - 1;
    if (count % 2 === 1) {
      const at = out.lastIndexOf(mark);
      out = out.slice(0, at) + out.slice(at + mark.length);
    }
  }
  return out;
}
