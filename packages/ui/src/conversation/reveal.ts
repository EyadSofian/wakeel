import { stream } from "../motion";

/**
 * How much of a streamed reply to show at each animation frame (ADR-091). Deltas arrive in steps
 * (every 50–250 ms, in bursts when the network holds tokens back); shown as they land, the text
 * jumps a phrase at a time and stops between. This turns the steps into a steady flow:
 *
 * - **Pace.** What has arrived is revealed at the speed that shows the last of it `stream.maxLag`
 *   after it arrived. While deltas keep coming that is the model's own speed; a burst after a pause
 *   is spread out instead of landing at once; and a short stall in the stream is covered by the
 *   text flowing a little slower rather than stopping. The first word shows on the next frame, and
 *   the rest when the stream ends follows within the same lag. The first piece shows at once.
 * - **Words.** Arabic appears a whole word at a time, and while streaming an unfinished Arabic word
 *   is held back: its letters take another shape when the next letter joins them, so a half word
 *   would visibly change as it completes. Latin text, and any run longer than `stream.wordMax` (a
 *   URL, a reference code), appears a grapheme at a time, never splitting a pair or a mark from its
 *   letter.
 *
 * Pure: times are passed in, so it is tested frame by frame without a real clock. Positions are
 * UTF-16 indexes into `text`.
 */
export class TextReveal {
  /** The text to reveal: everything that has arrived. */
  text = "";
  #streaming = false;
  #everStreamed = false;
  #shown = 0;
  #budget = 0;
  #lastTick: number | undefined;
  #lastArrival = Number.NEGATIVE_INFINITY;
  #endedAt: number | undefined;

  /** Whether the stream has ended and all of its text is shown. */
  get done(): boolean {
    return !this.#streaming && this.#shown >= this.text.length;
  }

  /**
   * The text so far, received at `now` (ms). `streaming` is false once the final text is known.
   * Text that never streamed (a message from history) is shown whole at the next tick.
   */
  target(text: string, now: number, streaming: boolean): void {
    if (streaming && !this.#everStreamed) {
      this.#everStreamed = true;
      this.#lastTick ??= now;
      // The first piece shows at the very first tick: the wait for the first words is over.
      this.#budget = 1;
    }
    if (!text.startsWith(this.text.slice(0, this.#shown))) {
      // The final text differs from the partial (the reply was revised): keep what still matches.
      let common = 0;
      while (common < this.#shown && text[common] === this.text[common]) common++;
      this.#shown = wordStart(text, common);
    }
    if (text.length > this.text.length) this.#lastArrival = now;
    if (this.#streaming && !streaming) this.#endedAt = now;
    this.text = text;
    this.#streaming = streaming;
  }

  /** The number of UTF-16 units of `text` to show at `now` (ms). Call once per animation frame. */
  tick(now: number): number {
    if (!this.#everStreamed) {
      this.#shown = this.text.length;
      return this.#shown;
    }
    const dt = Math.max(0, now - (this.#lastTick ?? now));
    this.#lastTick = now;
    const lag = stream.maxLag * 1000;
    // A word held back past two lags is shown: deltas come at least every 250 ms while the model
    // writes, so this long a silence means the stream paused, not the word.
    const quiet = now - this.#lastArrival > 2 * lag;
    const available = this.#streaming && !quiet ? settledEnd(this.text) : this.text.length;
    const backlog = available - this.#shown;
    if (backlog <= 0) {
      this.#budget = Math.min(this.#budget, 0);
      return this.#shown;
    }
    // Everything that has arrived is shown by `deadline`: the newest arrival plus the lag, or, once
    // the stream has ended, the end plus the lag. Revealing at exactly the speed that meets it keeps
    // the flow even: no rushing ahead to wait for the next delta.
    const deadline = (this.#streaming ? this.#lastArrival : (this.#endedAt ?? this.#lastArrival)) + lag;
    this.#budget += (backlog / Math.max(deadline - now, 1)) * dt;
    while (this.#budget > 0 && this.#shown < available) {
      const next = nextStop(this.text, this.#shown, available);
      // A whole word costs at most an average word's characters, so a long Arabic word does not
      // leave a pause after it; the deadline still bounds how far ahead of the pace this runs.
      this.#budget -= Math.min(next - this.#shown, WORD_COST);
      this.#shown = next;
    }
    // Time spent waiting for text is not saved up for later.
    if (this.#shown >= available) this.#budget = Math.min(this.#budget, 0);
    return this.#shown;
  }
}

const SPACE = /\s/u;
/** Characters of budget a whole word costs at most: about an average Arabic word and its space. */
const WORD_COST = 5;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Letters of the Arabic script, which join: their shape depends on the letter after them. */
const JOINING = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

/** Whether `word` should only ever be shown whole: a joining-script word of ordinary length. */
const wholeWord = (word: string) => JOINING.test(word) && [...word].length <= stream.wordMax;

/** Where the text that is surely final ends while streaming: before an unfinished Arabic word. */
function settledEnd(text: string): number {
  const start = wordStart(text, text.length);
  return wholeWord(text.slice(start)) ? start : text.length;
}

/** The start of the word that `at` falls in, so a revised text resumes on a whole word. */
function wordStart(text: string, at: number): number {
  let i = Math.min(at, text.length);
  while (i > 0 && !SPACE.test(text[i - 1] as string)) i--;
  return i;
}

/**
 * The next place to stop revealing after `from`, never past `limit`: past the next Arabic word and
 * the spaces after it, or one grapheme on in Latin text and long tokens, so a pair or a mark stays
 * with its character.
 */
function nextStop(text: string, from: number, limit: number): number {
  let i = from;
  while (i < limit && SPACE.test(text[i] as string)) i++;
  let end = i;
  while (end < text.length && !SPACE.test(text[end] as string)) end++;
  if (!wholeWord(text.slice(wordStart(text, i), end))) {
    const [first] = graphemes.segment(text.slice(i, Math.min(end, limit)));
    end = first ? i + first.segment.length : i;
    if (end < text.length && !SPACE.test(text[end] as string)) return Math.min(Math.max(end, i + 1), limit);
  }
  while (end < limit && SPACE.test(text[end] as string)) end++;
  return Math.min(end, limit);
}
