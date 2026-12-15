# Design review — p18-13 Knowledge ingestion (ADR-082)

Screens: knowledge empty, knowledge sources (reading, ready with gaps, ready, failed sync, a refused upload, the floating activity), documents, test search. Light at 1440 and dark at 1280 with Arabic content (the `flows` project, as before); the 293 `shots` baselines re-run unchanged.

## Pass 1 (what was wrong)

1. The source list was a table with a status badge and "Parsing 1 of 3". A site with failed pages stopped at "130 of 144" with nothing saying why: the API did not count failed documents at all. The summary now carries `failed`, the source's own sync error and the newest document failure, and the card says "14 could not be read" with the reason and the catalogue's fix.
2. The card counted a crawl as finished when its pages were queued (`status: ready`), not read. The phase now comes from the documents (`ingest.ts`), and the vibe build uses the same rule, so it no longer drafts the agent before the site is indexed.
3. The Arabic file name in the upload row was aligned right while its status line was aligned left. Names are now isolated with `bdi dir="auto"` inside a left-aligned line (measured: x equals the row's start).
4. The floating activity covered the Retry button of the last card. The list now has room under it the height of the activity.
5. The Tables RTL baselines on main still showed the old "Botbress" shell (2 % of pixels off); re-shot here.

## Pass 2 checklist

| # | Result | Evidence |
|---|---|---|
| 1 | pass | Turquoise only on Choose files, the reading card's border light, the active stage chip and the activity spinner. |
| 2 | pass | Glow and the travelling border appear only on what is running (ADR-082); a ready card gets one settle ring and then rests. |
| 3 | pass | Green only on Ready, amber on Ready with gaps and the failed share of the rail, red on a failed sync and a refused upload. |
| 4 | pass | Dark uses its own surface steps; the reading card's glow is the faint token, not a lighter panel. |
| 5 | pass | Regular, medium and semibold; no all-caps; stage names in sentence case. |
| 6 | pass | "Drop your knowledge here", "Read website", "Text, page or sitemap", "Retry", "Knowledge ready". |
| 7 | pass | Long URLs and Arabic names truncate in one line with the full text in the card's accessible name. |
| 8 | pass | Cards 18, chips and phase pills full, controls 8–10. |
| 9 | pass | Shadow only on the floating activity. |
| 10 | pass | One padding per card (24/28) and one gap (16) between cards. |
| 11 | pass | Each source shows its own real counters; nothing is estimated. |
| 12 | pass | Phosphor throughout the new parts (duotone tiles, bold spinners). |
| 13 | pass | The running stage is the only expanded chip and carries `aria-current="step"`. |
| 14 | pass | Sync and Remove are 36 px targets; Retry is a compact button. |
| 15 | pass | Arabic labels, file names, document titles and failure titles render with `dir="auto"`. |
| 16 | pass | Every failure shows what happened and the fix from errors.ts; a refused upload shows the server's title and stays retryable. |
| 17 | pass | Empty, loading (skeleton), error (problem banner) and RTL content are covered by the spec. |
| 18 | pass | All actions are buttons reachable by Tab; dropping is a shortcut for Choose files. |
| 19 | fail → noted | Knowledge is still shot only in the `flows` project (light 1440, dark 1280), not every size and theme; adding it to `screens.ts` is the next pass. |
