# Streamed reply timing, before and after ADR-091 (p26-1)

Measured on 2026-12-12 on Eyad's Mac.
- **Before:** main `ba9693cd`.
- **After:** branch `p26-1-smooth-streaming`.

Each side gets the same model streams. They come from `packages/testing/src/stream-scenario.ts`:
- **Replies:** an Arabic course answer (700 characters), the same answer in English (860), and the Arabic one four times over (2,800).
- **Seed:** 7.
- **Pace:** about 60 tokens a second.
- **Two cadences:**
  - `steady`: ±40 % jitter between tokens;
  - `clumpy`: the network also holds tokens back for 120–320 ms about once a second, then hands them over in one read.

To reproduce:

```bash
pnpm stream:timing worker                  # worker hop, fake clock
REDIS_URL=redis://127.0.0.1:6379 pnpm stream:timing redis   # Redis + SSE hop, real time
pnpm stream:timing frames --json /tmp/frames.json
STREAM_FRAMES=/tmp/frames.json STREAM_LABEL=after STREAM_PAGE=test pnpm studio:stream   # what the screen shows
```

The browser numbers for "before" were taken from a clean checkout of `ba9693cd`. That checkout had this branch's measurement spec copied in, so the old client rendered the old server's frames.

## 1. Worker: what is published

Arabic reply. The English one is within a few percent. `clumpy` cadence where it differs.

| Path | Deltas | Time between deltas (median / max) | New characters per delta (median / max) | SSE bytes | Run-view frames |
|---|---|---|---|---|---|
| Model stream itself | 226 tokens | 16 / 283 ms | 3 / 7 | — | — |
| Agent (Studio v2), **before** | 226: one per token | 16 / 283 ms (every stall passes through) | 3 / 7 | 246 KB | 226 |
| Agent, **after** | 67 | 50 / 250 ms | 9 / 67 (after a stall) | 74 KB | 56 |
| Autonomous Node, **before** | 16 | 250 / 250 ms | 46 / 74 | 17 KB | — |
| Autonomous Node, **after** | 67 | 50 / 250 ms | 9 / 67 | 73 KB | — |

Long reply (2,800 characters):
- **Agent path:** before, 911 frames and 2.6 MB; after, 232 frames and 609 KB.
- **Autonomous Node:** before, 63 frames and 182 KB; after, 232 frames and 609 KB. It has more bytes now, because it sends 4–20 times a second instead of 4. The window widens with the text, so this stays bounded.

## 2. Redis and API SSE: what the reader receives

Real Redis 7, the API's `Signals` subscriber, frames written as `apps/api` writes them, read with `fetch` and a stream reader as the Studio does. Steady cadence, real time.

| Path | Latency added (median / max) | Frames per read | Gap max |
|---|---|---|---|
| Agent, before (Arabic) | 0.8 / 4 ms | 1.0 | 24 ms (the model's own) |
| Agent, after (Arabic) | 0.9 / 2.3 ms | 1.0 | 52 ms (the 50 ms window) |
| Agent, after (English) | 1.5 / 7.5 ms | 1.0 | 57 ms |

Nothing on this hop holds frames back or glues them together. Two things were not measured locally, and nothing in the config suggests they buffer:
- **Caddy:** `/v1` flushes at once and has no `encode`.
- **Railway's edge.**

The responses now say `no-transform` and `x-accel-buffering: no` in any case.

## 3. Screen: what the Studio test chat shows

Measured on the Test page at 1440 × 900 in Playwright's Chromium, with the CPU slowed four times. The visible text of the reply's bubble is sampled on every animation frame. The `clumpy` cadence runs on every path. Times are in ms; jumps are in characters.

| Reply | Path | First visible character | Largest pause | Pause, 95th percentile | Largest jump | Visible changes | Frames over 50 ms | Text complete after the stream ends |
|---|---|---|---|---|---|---|---|---|
| Arabic, 700 chars | Agent (Studio v2) | 25.2 → **74** | 283.4 → **150** | 33.4 → **66.7** | 51 → **12** | 169 → **121** | 0 → **0** | -103.6 → **211.9** |
| Arabic, 700 chars | Autonomous Node | 11.5 → **64** | 250.1 → **166.7** | 250.1 → **66.7** | 69 → **18** | 16 → **115** | 0 → **0** | -100.6 → **218.6** |
| English, 860 chars | Agent (Studio v2) | 11.9 → **23.8** | 183.3 → **50** | 33.3 → **33.3** | 36 → **8** | 185 → **228** | 0 → **0** | -108.3 → **253.7** |
| English, 860 chars | Autonomous Node | 14.9 → **14.1** | 250.1 → **50** | 250.1 → **33.4** | 71 → **10** | 17 → **199** | 0 → **0** | -105.3 → **260.7** |
| Long Arabic, 2,800 chars | Agent (Studio v2) | 19.1 → **113.8** | 333.4 → **200** | 33.4 → **50.1** | 61 → **17** | 631 → **481** | 0 → **0** | -106.9 → **221.2** |
| Long Arabic, 2,800 chars | Autonomous Node | 17.9 → **114.9** | 300 → **200** | 283.3 → **66.6** | 106 → **18** | 61 → **466** | 0 → **0** | -108.1 → **222.3** |

How to read it:

- **Jumps.** The most text that appears in one frame falls from 36–106 characters to 8–18. Before, the Autonomous Node path added a phrase four times a second (median 43–53 characters). Now it changes 115–240 times per reply, a word or a few letters at a time.
- **Pauses.** English no longer pauses longer than three frames. Arabic still pauses up to 150–200 ms where the model stream itself stalled for longer than the 240 ms lag (the `clumpy` cadence stalls up to 320 ms). Hiding those would mean trailing further behind; the lag token decides that, and it was left at `duration.slower`.
- **First character.**
  - English is unchanged (14–24 ms).
  - Arabic shows its first word once that word is complete, 64–114 ms after the first delta. Showing it letter by letter would make its letters change shape as the next ones join.
- **End.** Before, the text was complete about 100 ms before `message.created` arrived, because the final delta came first. After, the reveal finishes about 210–260 ms after the stream ends, which is the lag by design.
- **Rendering.** Before or after, at these lengths with the CPU slowed 4×, no frame took longer than 50 ms. Rendering was never the cause. The Markdown memo and the `seen` set change keep it that way for longer chats.

Recordings, cropped to the chat and lined up at the moment the message is sent, before on the left and after on the right:
- `docs/design-reviews/p26-1/side-by-side-agent-arabic.webm`
- `docs/design-reviews/p26-1/side-by-side-autonomy-arabic.webm`

Stills at 1.2 s and 2.0 s are next to them.

## Not covered

- **Real provider streams and Railway's edge.** Both were replaced by the seeded replica and local servers. A short capture against production, with Eyad's go-ahead, would confirm the provider's pacing and that the edge does not buffer.
- **The demo page** was checked visually with a stand-in Bridge (whole Arabic words, view follows the text), not timed.
