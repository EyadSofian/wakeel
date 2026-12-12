import { modelStream, RTL_FIXTURES, STREAM_REPLIES } from "@wakeel/testing";
import { describe, expect, test } from "vitest";
import { TextReveal } from "../src/conversation/reveal";
import { stream } from "../src/motion";

/**
 * ADR-091: streamed reply text is shown as a steady flow. The reveal follows the arrival rate, never
 * trails what arrived by more than `stream.maxLag`, shows whole words, and finishes what it was
 * showing when the stream ends instead of jumping. Times are passed in; nothing sleeps.
 */

const FRAME = 1000 / 60;
const MAX_LAG_MS = stream.maxLag * 1000;

/** Runs a timed sequence of targets through a reveal at 60 frames a second; returns each frame. */
function play(
  targets: { atMs: number; text: string; streaming?: boolean }[],
  { until }: { until?: number } = {},
): { at: number; shown: string }[] {
  const reveal = new TextReveal();
  const frames: { at: number; shown: string }[] = [];
  const end = until ?? (targets.at(-1)?.atMs ?? 0) + 2_000;
  let next = 0;
  for (let at = 0; at <= end; at += FRAME) {
    while (next < targets.length && (targets[next] as { atMs: number }).atMs <= at) {
      const t = targets[next++] as { atMs: number; text: string; streaming?: boolean };
      reveal.target(t.text, t.atMs, t.streaming ?? true);
    }
    frames.push({ at, shown: reveal.text.slice(0, reveal.tick(at)) });
  }
  return frames;
}

/** Deltas every `every` ms carrying the whole text so far, as the worker sends them. */
function deltas(text: string, every: number, cadence: "steady" | "clumpy" = "steady") {
  const chunks = modelStream(text, { cadence });
  const out: { atMs: number; text: string; streaming?: boolean }[] = [];
  let sofar = "";
  let lastAt = Number.NEGATIVE_INFINITY;
  for (const c of chunks) {
    sofar += c.text;
    if (c.atMs - lastAt >= every) {
      out.push({ atMs: c.atMs, text: sofar });
      lastAt = c.atMs;
    }
  }
  const end = (chunks.at(-1) as { atMs: number }).atMs;
  out.push({ atMs: end, text: sofar }, { atMs: end + 120, text: sofar, streaming: false });
  return out;
}

/** Gaps between frames where the visible text grew, while there was text waiting to be shown. */
function stalls(frames: { at: number; shown: string }[], full: string) {
  const grew = frames.filter((f, i) => i > 0 && f.shown.length > (frames[i - 1] as { shown: string }).shown.length);
  const last = grew.findIndex((f) => f.shown.length === full.length);
  const during = grew.slice(0, last === -1 ? undefined : last + 1);
  return during.slice(1).map((f, i) => f.at - (during[i] as { at: number }).at);
}

describe("TextReveal", () => {
  test("text that is not streaming is shown whole at once", () => {
    const reveal = new TextReveal();
    reveal.target("Hello there", 0, false);
    expect(reveal.tick(0)).toBe("Hello there".length);
    expect(reveal.done).toBe(true);
  });

  test("the first word shows at once, without waiting for more", () => {
    const frames = play([{ atMs: 0, text: "أهلاً بيك " }]);
    expect(frames[0]?.shown).toBe("أهلاً ");
    const reveal = new TextReveal();
    reveal.target("Goo", 100, true);
    expect(reveal.text.slice(0, reveal.tick(100))).toBe("G");
  });

  // The longest pause between visible changes, in frames. Arabic waits for each word to be complete
  // (letters change shape as the next joins), so a long word can pause the flow a little longer;
  // before ADR-091 both paused 250 ms and then jumped a phrase.
  for (const [lang, label, every, maxGap] of [
    ["english", "50 ms deltas", 50, 4],
    ["english", "250 ms deltas", 250, 6],
    ["arabic", "50 ms deltas", 50, 8],
    ["arabic", "250 ms deltas", 250, 10],
  ] as const)
    test(`${lang}, ${label}: the text grows every few frames instead of in jumps`, () => {
      const full = STREAM_REPLIES[lang];
      const frames = play(deltas(full, every));
      expect(frames.at(-1)?.shown).toBe(full);
      // From the second delta on: before it, only the first few characters exist to show.
      const second = deltas(full, every)[1]?.atMs ?? 0;
      const gaps = stalls(
        frames.filter((f) => f.at >= second),
        full,
      );
      expect(Math.max(...gaps)).toBeLessThanOrEqual(maxGap * FRAME + 1);
      // A step is at most a couple of words, never a phrase.
      const steps = frames.slice(1).map((f, i) => f.shown.length - (frames[i] as { shown: string }).shown.length);
      expect(Math.max(...steps)).toBeLessThanOrEqual(every === 50 ? 16 : 24);
    });

  for (const lang of ["arabic", "english"] as const)
    test(`${lang}: a network that holds tokens back still gives small steps, not phrase jumps`, () => {
      const full = STREAM_REPLIES[lang];
      const frames = play(deltas(full, 50, "clumpy"));
      expect(frames.at(-1)?.shown).toBe(full);
      const steps = frames.slice(1).map((f, i) => f.shown.length - (frames[i] as { shown: string }).shown.length);
      expect(Math.max(...steps)).toBeLessThanOrEqual(24);
    });

  test("the shown text never trails what arrived by much more than the lag token", () => {
    const full = STREAM_REPLIES.english;
    const targets = deltas(full, 250);
    const frames = play(targets);
    for (const f of frames) {
      const arrived = [...targets].reverse().find((t) => t.atMs <= f.at - MAX_LAG_MS - 3 * FRAME);
      if (!arrived) continue;
      // Up to one held-back word plus a frame's worth of characters.
      expect(f.shown.length).toBeGreaterThanOrEqual(arrived.text.trimEnd().lastIndexOf(" ") - 4);
    }
  });

  test("a burst after a pause is spread over a few frames, not shown in one jump", () => {
    const first = "The course runs for six weeks, ";
    const burst = `${first}two evenings a week, with one complete project from initiation to closing. `;
    const frames = play([
      { atMs: 0, text: first },
      { atMs: 400, text: burst },
    ]);
    const after = frames.filter((f) => f.at >= 400);
    const steps = after.slice(1).map((f, i) => f.shown.length - (after[i] as { shown: string }).shown.length);
    expect(Math.max(...steps)).toBeLessThan((burst.length - first.length) / 3);
    const doneAt = after.find((f) => f.shown === burst.trimEnd() || f.shown === burst)?.at ?? Number.POSITIVE_INFINITY;
    expect(doneAt - 400).toBeLessThanOrEqual(MAX_LAG_MS + 2 * FRAME);
  });

  test("an Arabic word is never shown half-written, in Arabic and mixed text", () => {
    const arabic = /[\u0600-\u06FF]/u;
    const texts = [...RTL_FIXTURES.map((f) => f.text), STREAM_REPLIES.arabic];
    for (const full of texts)
      for (const f of play(deltas(full, 50))) {
        const before = f.shown.at(-1) ?? " ";
        const after = full[f.shown.length] ?? " ";
        expect(arabic.test(before) && arabic.test(after), `${full} cut after ${f.shown.length}`).toBe(false);
      }
  });

  test("Latin text flows a character at a time", () => {
    const frames = play(deltas(STREAM_REPLIES.english, 50));
    const cutInsideWord = frames.some(
      (f) => /\w$/u.test(f.shown) && /^\w/u.test(STREAM_REPLIES.english.slice(f.shown.length)),
    );
    expect(cutInsideWord).toBe(true);
  });

  test("a word still being written is held back, then shown once it is complete", () => {
    const reveal = new TextReveal();
    reveal.target("مرحبا بيك في دور", 0, true);
    expect(reveal.text.slice(0, reveal.tick(200))).toBe("مرحبا بيك في ");
    reveal.target("مرحبا بيك في دورة الإدا", 220, true);
    expect(reveal.text.slice(0, reveal.tick(400))).toBe("مرحبا بيك في دورة ");
    reveal.target("مرحبا بيك في دورة الإدارة", 420, false);
    expect(reveal.text.slice(0, reveal.tick(800))).toBe("مرحبا بيك في دورة الإدارة");
  });

  test("a held-back word shows once the stream has been quiet for two lags", () => {
    const reveal = new TextReveal();
    reveal.target("جاري البحث عن طلب", 0, true);
    expect(reveal.text.slice(0, reveal.tick(MAX_LAG_MS))).toBe("جاري البحث عن ");
    expect(reveal.text.slice(0, reveal.tick(2 * MAX_LAG_MS - FRAME))).toBe("جاري البحث عن ");
    expect(reveal.text.slice(0, reveal.tick(2 * MAX_LAG_MS + FRAME))).toBe("جاري البحث عن طلب");
  });

  test("a long unbroken token is cut by graphemes, never inside a pair or before a mark", () => {
    const token = "X7Q9".repeat(30);
    const withMarks = `${"السَّلَامُ".repeat(8)}🙏🏽`;
    for (const full of [`رقم المرجع: ${token} تمام`, withMarks]) {
      for (const f of play(deltas(full, 50))) {
        const last = f.shown.charCodeAt(f.shown.length - 1);
        expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
        expect(/^\p{M}/u.test(full.slice(f.shown.length))).toBe(false);
      }
    }
  });

  test("when the stream ends, the rest is shown within the lag, not snapped and not dragged out", () => {
    const full = STREAM_REPLIES.english;
    const frames = play([
      { atMs: 0, text: full.slice(0, 40) },
      { atMs: 100, text: full, streaming: false },
    ]);
    const done = frames.find((f) => f.shown === full);
    expect(done?.at).toBeGreaterThan(100 + FRAME);
    expect((done?.at ?? Number.POSITIVE_INFINITY) - 100).toBeLessThanOrEqual(MAX_LAG_MS + 2 * FRAME);
  });

  test("a final text that differs from the partial keeps what still matches and goes on from there", () => {
    const reveal = new TextReveal();
    reveal.target("The price is EGP 12,000 for the ", 0, true);
    const before = reveal.tick(1_000);
    expect(before).toBeGreaterThan(10);
    reveal.target("The price is EGP 12,500 for the course.", 1_000, false);
    expect(reveal.tick(1_000)).toBeLessThanOrEqual("The price is EGP ".length);
    expect(reveal.text.slice(0, reveal.tick(2_000))).toBe("The price is EGP 12,500 for the course.");
  });

  test("done only once the stream has ended and everything is shown", () => {
    const reveal = new TextReveal();
    reveal.target("one two ", 0, true);
    reveal.tick(1_000);
    expect(reveal.done).toBe(false);
    reveal.target("one two three", 1_000, false);
    reveal.tick(2_000);
    expect(reveal.done).toBe(true);
  });
});
