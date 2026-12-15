# p26-1 Streamed replies flow at a steady pace (ADR-091)

**Screens.**
- Static shots: `agent-test` (light and dark, 1280 and 1440), `agent-test-empty`, and `agent-build-run` (default and rtl, light and dark, both sizes). These are the screens that render streamed text. They run with reduced motion, where text shows as it arrives, so they are expected to match the baselines. All 16 do, unchanged.
- Motion: recorded with `pnpm studio:stream` (`STREAM_PAGE=test STREAM_VIDEO=1`), before (main `ba9693cd`) and after, on the same timed streams. Frames are in `docs/design-reviews/p26-1/`.
- Demo page: checked at 390 × 844 and 1280 × 800 with a stand-in Bridge replaying the same Arabic reply.

**Fixtures.**
- An Arabic course answer with English terms, Arabic-Indic digits, bold text, a list and a numbered list.
- The same answer in English.
- A 2,800-character Arabic answer.
- `packages/testing/fixtures/rtl.ts` in the reveal unit tests: diacritics, emoji with a skin tone, a 120-character token, a URL and mixed direction.

## First pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 15 | RTL | fail | The before frames show half-written Arabic words mid-stream: "الم" from المشاريع at 1.2 s (`autonomy-arabic-1.2s.png`), and "مع" from معتمدة (`agent-arabic-1.2s.png`). In the first version of the reveal, a held-back word was released after one lag of quiet. With 250 ms deltas that is just before the next delta, so the frame-by-frame replay showed "صب" from صباحية |
| 19 | Unconsidered element | fail | Long replies: the reveal ran ahead of the deltas and then stopped to wait. The largest pause on the 2,800-character reply was 383 ms, worse than before (333 ms) |
| 19 | Unconsidered element | fail | The first character appeared 46–108 ms after the first delta, against 12–25 ms before. The first piece waited for the next animation frame and was then spread over the lag |
| 17 | States | fail | Demo page: when `turn.completed` added the copy and reply row under a finished answer, the bubble's wrapper changed. React remounted it and any text still being revealed would appear all at once |

## Fixes

- **Whole Arabic words (15).** While streaming, an unfinished Arabic word is held back, and Arabic is revealed a whole word at a time. A held word shows only after the stream has been quiet for two lags (480 ms), longer than the widest delta window (250 ms). A unit test covers every RTL fixture. In the after frames at 1.2 s and 2.0 s, every Arabic word is complete.
- **Pace (19).** The reveal no longer follows the measured arrival pace. It shows each arrival exactly `stream.maxLag` later, so it never runs ahead and a short stall is covered by a slower flow. Largest pauses after the fix: 2,800 characters, 383 → 200 ms; English, 100 → 50 ms.
- **First character (19).** The reveal shows its first piece at the first tick, in a layout effect before paint. English is back to 14–24 ms. Arabic shows its first word once it is complete, at 64–114 ms; that trade is recorded in the ADR.
- **Demo wrapper (17).** A bot message keeps the same wrapper with or without its copy and reply row, and a partial uses that wrapper too. The final message also keeps the partial's render key (`streamKey`) in both the Studio and the demo.

## Second pass

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Accent use | pass | No colour changed. The 16 static shots match the baselines at 0.1 % |
| 2 | Decoration | pass | The reveal changes only how much text is in the bubble. No fade, glow or blur was added |
| 3 | Status colours | pass | Unchanged. The run footer still shows "3.9 s · show this run" in secondary text |
| 4 | Dark hierarchy | pass | `agent-build-run/rtl-dark-1280.png` is identical to its baseline |
| 5 | Type weights and caps | pass | The bubble uses the same Markdown renderer. Bold stays bold, and an unclosed `**` mid-reveal is dropped rather than shown as asterisks (`withoutOpenMarks`, unit tested) |
| 6 | Sentence case | pass | No copy changed |
| 7 | Truncation and overlap | pass | Text grows inside the bubble, which wraps as before. The 120-character token is revealed a grapheme at a time and wraps (unit test) |
| 8 | Radii | pass | Unchanged |
| 9 | Shadows | pass | Unchanged |
| 10 | Spacing | pass | Unchanged. The demo's extra wrapper is `flex flex-col gap-1` with one child, so it adds no space; the demo final frame shows the same spacing as before |
| 11 | Card grids | pass | Not applicable, no layout change |
| 12 | Icons | pass | Unchanged |
| 13 | Selection and primary action | pass | Unchanged |
| 14 | Empty space and cramping | pass | While a reply grows, the transcript now follows it when the reader is at the bottom. In `demo-phone-1.6s.png` the newest line is in view |
| 15 | RTL | pass | In `agent-arabic-2.0s.png` and `autonomy-arabic-2.0s.png` (after side), Arabic is right-aligned with whole words. Mixed "الـ Agile" and "PMP" keep their order, and Arabic-Indic digits are intact. A UTF-8 split across two upstream reads is now decoded whole in the demo relay (test) |
| 16 | Names and errors | pass | No names or errors changed |
| 17 | States | pass | Empty: `agent-test-empty` matches its baseline. Loading: "…" until the first piece, then text. Error: unchanged and dropped partials as before. Long content: the 2,800-character recording. Reduced motion: the text shows as it arrives, which is what the static shots exercise |
| 18 | Focus ring | pass | `agent-build-run` keeps the composer's focus ring, matching the baseline |
| 19 | Unconsidered element | pass, with one open question | Demo page: a long answer becomes a panel of sections (ADR-061) once its **second** labelled line arrives. Mid-stream this changes the layout of what the reader is reading (`demo-phone-1.6s.png` → `demo-phone-3.4s.png`). The behaviour predates this task and is unchanged. When the panel should form while streaming is a design decision, so it is asked in the PR instead of guessed |

**Motion frames.**
- **Before:** jumps of 43–69 characters every 250 ms on the Autonomous Node path. On the agent path, pauses of up to 283 ms and then 51 characters at once.
- **After:** a word or a few letters at a time, with no visible step. The largest pause is 150 ms (Arabic, the model stream's own stall) or 50 ms (English).
- Side-by-side recordings: `p26-1/side-by-side-agent-arabic.webm` and `p26-1/side-by-side-autonomy-arabic.webm`.

Result: pass on the second pass, with the demo panel timing raised as an owner decision.
