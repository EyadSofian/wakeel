# ADR-091: Streamed replies flow at a steady pace

**Status:** proposed — Eyad, 2026-12-12: the streaming is right in principle but "stutters": the text stops, then jumps. Amends ADR-062 (the 250 ms rate) and the design system's motion tokens (§2.6). · Task: p26-1

## Context

A reply's text travels model → worker → Redis → API (SSE) → Studio test chat or demo page. Before changing anything, each hop was measured with one Arabic and one English reply of about 800 characters, plus a long Arabic one (2,800), fed with the same timed model stream (`packages/testing/src/stream-scenario.ts`). The full tables are in `docs/perf/p26-1-streaming.md`.

| Hop | What it did | Effect on screen |
|---|---|---|
| Worker, agent path (Studio v2, `apps/worker/src/agent/turn.ts`) | Published **every model token** at once, each carrying the whole text so far, and published it again on `agent-events` for the run view | Every hiccup of the provider's stream reached the screen unchanged: pauses of up to 283–333 ms, then 51–64 characters at once. 226 frames and 246 KB for an 800-character Arabic reply; 909 frames for 2,800 characters, growing with the square of the length |
| Worker, Autonomous Node path (`apps/worker/src/turn/deltas.ts`) | At most one delta per 250 ms (ADR-062) | The text moved in 43–56-character jumps, four times a second |
| Redis and API SSE | Median 0.6–0.8 ms added, 4 ms at most, one frame per read: nothing held back | None |
| Proxies | `/v1` in Caddy flushes at once and has no `encode`; the API has no compression | None measured. Railway's edge was not measured; responses said nothing about transforms |
| Client | Each delta was written into the bubble as it landed. The bubble was replaced (remounted) when the final message arrived. A growing bubble did not keep the view at the bottom | Pauses and jumps came straight from the deltas. With 4× CPU throttling no frame took longer than 50 ms and no long task was recorded, so rendering cost was **not** the cause at these lengths |

So the stutter came from **when text was shown**, not from slow rendering or buffering on the path.

## Options

1. **Smooth on the server only.** Send small deltas at a fixed pace. The provider's own pauses and the network still reach the screen as stops and jumps.
2. **Smooth on the client only.** Reveal arrived text at a steady pace. With 250 ms deltas the reveal must either trail by a quarter second or still jump. The agent path would still send hundreds of full-text frames.
3. **Both** *(chosen)*. The server sends regular, small deltas. The client reveals them as one flow, never more than a fixed lag behind.

A delta that carries only the new characters would cut bytes further. It would change the `message.delta` contract ("text is the whole message so far, so a client only replaces"), which Bridge API clients rely on. Not done.

## Decision

**Server**

- **One pace for both paths.** A message's partial text goes out at once, then at most one delta per `deltaInterval(length)` = 50 ms, stretching to 250 ms for long text. The window grows by one millisecond per 32 characters, from 1,600 characters up to 8,000. The latest text always goes. This replaces ADR-062's fixed 250 ms. A short reply moves 20 times a second, and a long report still sends bounded bytes, because each delta carries the whole text.
- **The agent path uses the same publisher** (`apps/worker/src/agent/deltas.ts`) instead of publishing per token.
- **The run view gets tokens merged per step,** at most every 50 ms.
- **Any other run event** (step or tool finished, message) first sends the pending delta and tokens, so order is kept and the reader never waits for a timer.
- **SSE responses** (Bridge, emulator, agent run events, the demo pass-through) send:
  - `cache-control: no-store, no-transform` and `x-accel-buffering: no`, so no proxy or CDN compresses or holds the stream;
  - headers at once, with no Nagle delay.
- **The demo server decodes the upstream stream as one UTF-8 stream.** It used to decode each read on its own, which could cut an Arabic letter in two.

**Client** (`packages/ui`, used by the Studio test chat and the demo page)

- `TextReveal` decides how much of the arrived text to show on each animation frame. It reveals at exactly the speed that shows the newest text `stream.maxLag` (240 ms, `duration.slower`) after it arrived.
  - While deltas keep coming, that is the model's own speed.
  - A burst after a pause is spread over the lag.
  - A stall shorter than the lag is covered by the text flowing slower, not stopping.
  - When the stream ends, the rest follows within the lag.
  - The first word shows on the next frame.
  - A first version also revealed at the measured arrival pace. It ran ahead of the deltas and then waited for the next one, and its largest pauses were up to twice as long. That rule was dropped.
- **Arabic** appears a whole word at a time. While the stream runs, an unfinished Arabic word is held back: its letters change shape as the next letter joins, so half a word would visibly change.
  - A word held back for two lags is shown, because the stream has paused.
  - **Latin text,** and any run longer than `stream.wordMax` (24), appears one grapheme at a time, so a surrogate pair or a combining mark is never split.
- An unclosed trailing `**` or `` ` `` is dropped while revealing, so no asterisks flash.
- **The final message keeps the partial's render key** (`streamKey`, `renderKey`). The bubble stays mounted and finishes its reveal instead of being swapped for a new one.
- **The transcript stays pinned to the bottom** while a reply grows, as long as the reader is there.
- **Markdown is parsed once per text.**
- **Delta ids are no longer copied** into the transcript's `seen` set.
- **With reduced motion,** text shows as it arrives.
- **Motion tokens:** `stream = { maxLag: duration.slower, wordMax: 24 }` joins `motion.ts` and design system §2.6.

## Consequences

- Measured after the change (same streams, same machine, CPU slowed 4×). Full tables in `docs/perf/p26-1-streaming.md`.
  - **Largest jump** (most characters added in one frame): from 36–106 to 8–18.
  - **Largest pause between visible changes:**
    - English: from 183–250 ms to 50 ms.
    - Arabic: from 250–333 ms to 150–200 ms. What remains is the model stream's own stalls longer than the lag.
  - **The agent path:**
    - one frame per 50 ms instead of one per token;
    - 74 KB instead of 246 KB for a 700-character reply;
    - 609 KB instead of 2.6 MB for 2,800 characters.
  - **First visible character:**
    - English: unchanged (14–24 ms).
    - Arabic: its first whole word, 64–114 ms after the first delta.
- The visible text trails the stream by about 240 ms by design, and a held-back Arabic word by up to two deltas. The final text shows within 240 ms of the stream's end. That trade buys a flow without stops: a person cannot see that text is a quarter second behind the model, but sees every stop.
- More Redis publishes per second on the Autonomous Node path: 20/s per message being written, instead of 4/s.
- More SSE bytes for Autonomous Node replies: 609 KB instead of 182 KB for 2,800 characters. The growing window bounds this to about 64 KB/s per message for 8,000+ characters of Arabic.
- `message.delta`'s contract is unchanged. Webhooks still never see deltas.
- `pnpm stream:timing` (worker and Redis hops) and `pnpm studio:stream` (what the test chat shows per frame) measure this again after any change to the path.
- Not measured: Railway's edge proxy in production, and real provider streams. The model stream is a seeded replica of provider pacing (steady, and with network stalls). A production capture would confirm both.
- Open: on the demo page a long answer becomes a panel of sections once its second labelled line arrives (ADR-061). Mid-stream that changes the layout under the reader. It predates this ADR; when the panel should form while streaming is Eyad's call.
