# Wakeelk local demo session

Session baseline: 30 November 2026, Africa/Cairo. Read [the detailed baseline](local-demo-baseline-2026-11-30.md) for architecture, code paths, evidence and limitations; do not restart the repository audit on each follow-up.

- Initial clean `main`: `3c9f129bf50869b527345cd62e6873de984c9305`. Current branch: `p13-dashboard-shell-direction` (onboarding was recorded on `p15-onboarding-local-demo`); no commits or external changes.
- Use Node `22.23.5` from `%LOCALAPPDATA%\wakeelk-runtime\node-v22.23.5-win-x64`, pnpm `9.12.0`. System Node 24 does not satisfy repository engines.
- Running: Studio 5173, API 3000, sandbox 4300 (two runners), egress 4400, worker metrics 9100. Loopback interfaces.
- Running Compose infrastructure: PostgreSQL/pgvector 55432, Redis 56379, RustFS S3 59000 / console 59001. Separate `wakeel` volumes, no other project's data reused. Existing 23 migrations applied to this new database.
- `.env` was newly created from development example with port/address overrides; no preexisting config/secrets replaced. Shell initializer normalized locally to LF; `.gitattributes` protects shell scripts. Fresh local bucket CORS allows only Studio origin for GET/PUT/HEAD.
- Core health, signup/login, canvas/autosave, bilingual deterministic emulator, actual trace UI and ten routes verified. Browser object upload/complete/download returns identical Arabic bytes.
- Demo bot: `http://127.0.0.1:5173/w/ws_01m8mwabz2dsdcfc69e84qna4c/b/bot_01m8mwaekhbzer51szwejz08h1`. Synthetic account/workspace only. Unpublished; no live integration. Send `مرحبا`, choose `تتبع الطلب`, inspect trace.
- Private synthetic login is in `test-results/onboarding/demo-credentials.private.json`; browser state in `demo-session.private.json`. Do not log or commit either. Test artifacts/helpers/logs/screenshots are ignored under the same directory.
- Typecheck: 23/23 tasks pass. Engine 479, autonomy 425, retrieval 369, API 198, Studio 401 and egress 222 tests pass. DB: 314 pass/six Windows `.bin/biome` subprocess failures. Sandbox: 267 pass/one timing failure; isolated timing test later passes.
- Selected browser suite: initial three pass/four fail during integration load; isolated reruns of all four failed cases pass, with no application/test changes. Do not run heavy integration suites during presentation.
- Aggregate `pnpm check` remains red: repository formatting against LF policy (827 errors in the latest dashboard run). Semantic Biome lint exits 0 with warnings/infos. The current licence check passes for 474 packages after adding the approved OFL font and regenerating notices.
- Not configured: real model keys/defaults, populated KB/reranker, parser, standalone shareable demo server, Chatwoot. No paid model calls or publication/external message performed.
- Historical inactivity-repeat issue remains supported by current code inspection. Old judge-token limit has been changed to 4096; real model quality not remeasured. Production isolation, security and backups remain separate acceptance gates.
- Subsequent dashboard direction now implements Plus Jakarta Sans, the 72px dark rail, custom Wakeelk navigation glyphs, 64px context bar and turquoise workspace overview. Arabic stays IBM Plex Sans Arabic. See [ADR-065](../adr/065-dashboard-shell-direction.md) and [the scoped review](../design-reviews/dashboard-shell-direction.md).

Dashboard verification: Studio 401/401 and shared UI 88/88 unit tests; focused typechecks; 33/33 final visual comparisons; two normal/reduced motion cases; all seven canvas/emulator journeys pass in the stable sequential run. Earlier concurrent-run failures are retained in the review. The Windows screenshot/motion launcher and UI Tailwind test launcher now invoke their actual Node CLIs. Visual workers are capped at two. Studio was restarted on PID 13904 after its stylesheet-export cache became stale; the other core services were preserved.

Dashboard counts describe the bot list page ("bots shown"), not a new global analytics API. Original card/state/editor icon migration and broader page composition are future slices; the existing runtime and model/integration prerequisites remain unchanged.

Next priority: establish required presentation scope and authorized test credentials/cost exposure for any real AI/RAG/integration path, then verify that path in isolated development fixtures. Keep the deterministic local path available. No database resets, volume cleanup, production modifications or deployment are authorized by this onboarding work.
