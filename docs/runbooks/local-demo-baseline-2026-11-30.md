# Wakeelk local demo baseline

Verified on 30 November 2026, Africa/Cairo. The core local platform runs and the deterministic bilingual demonstration works. AI responses, knowledge retrieval with real models, publishing and external integrations have separate unmet prerequisites. This baseline does not establish production acceptance.

## Repository and local changes

- Root: `C:\Users\Muhammad atya\Desktop\wakeel`.
- Initial branch: `main`; commit: `3c9f129bf50869b527345cd62e6873de984c9305`. Initial working tree was clean, with no `.env` or `node_modules`.
- Working branch for this task: `p15-onboarding-local-demo`, at the same commit. No commit, push, deployment or production change was made.
- Node requirement: `>=22.12.0 <23`; pnpm pinned to `9.12.0`. System Node is `24.18.0`; this session uses checksum-verified Node `22.23.5` under `%LOCALAPPDATA%\wakeelk-runtime\node-v22.23.5-win-x64` without replacing system Node.
- Docker Desktop was installed but stopped. It was started; Docker Engine reports `29.7.2`. Existing unrelated containers and volumes were preserved. Some unrelated containers configured to restart also started with Docker Desktop.
- Installed the frozen pnpm lockfile: 26 workspace projects, 473 third-party packages. No manifest or lockfile changes. Dependency build scripts stayed disabled under the repository policy.
- Created a previously absent, ignored `.env` from the development example, preserving its development secret values. Changed only local addresses/port mappings to avoid other projects' ports. No existing secrets were edited.
- Added `.gitattributes` with `*.sh text eol=lf`; converted the bucket initializer's local checkout to LF. This fixes the Linux shell failure caused by Windows `core.autocrlf=true`. The shell script has no semantic content changes.
- Created fresh `wakeel` Compose infrastructure and applied the existing 23 migrations after verifying there were zero app roles and zero public tables. No existing database was reset and no volumes were deleted.
- Configured CORS only on the fresh local `wakeel-dev` bucket: Studio origin `http://127.0.0.1:5173`, methods GET/PUT/HEAD. Saved its previous absent policy in the ignored evidence directory. This fixed a browser upload failure.
- Test-created sandbox loader cache was preserved under `test-results/onboarding/sandbox-loader-cache`; an LF-only snapshot rewrite was returned to its original checkout line endings. No application logic or visual design was changed.

## Architecture and implementation

The workspace includes `apps/*`, `packages/*`, `examples/*` and `tools`. Apps are processes; shared packages export TypeScript source. Engine and autonomy depend only on contracts and accept I/O ports; API/worker supply the infrastructure adapters. React UI primitives do not fetch application data. The retrieval package additionally exposes server adapters backed by DB and LLM packages.

### Applications

| Component and entry point | Responsibility and main connections | Runtime, configuration and exposure | Current evidence and limitations |
| --- | --- | --- | --- |
| `apps/api/src/main.ts`, `app.ts` | Fastify Studio and Bridge routes; auth, workspace/bot documents, models, files, knowledge, tables, versions, conversations, traces and evals. Uses auth, db, bridge, retrieval, llm and telemetry packages. | PostgreSQL, Redis/BullMQ, S3 and egress; DATABASE_URL, REDIS_URL, AUTH_SECRET, MASTER_KEY, S3_* and EGRESS_* groups. ROLE selects studio/bridge/all. Local loopback HTTP 3000; Studio proxies `/v1`. | Running; readiness and 198 integration tests pass. Readiness checks DB/Redis only, not every downstream service. |
| `apps/worker/src/main.ts` | Consumes turn, webhook, kb-ingest, kb-sync, eval and maintenance queues. Wires engine/autonomy to DB, models, retrieval, sandbox, egress and trace storage. | DATABASE_URL, REDIS_URL, MASTER_KEY, S3_*, EGRESS_*, SANDBOX_URL, PARSER_URL/TOKEN. No public business API; private metrics on 9100. | All six consumers start; actual emulator turns and maintenance jobs complete. Worker-specific full Vitest suite was not run. |
| `apps/studio/src/main.tsx`, `router.tsx` | React 19.3.1, Vite 8.3.8, TanStack Router/Query, XYFlow 12, Zustand, Monaco and Motion UI. | Browser app on 127.0.0.1:5173, same-origin API proxy; STUDIO_API_URL can select API upstream. | 401 unit tests pass; authentication, canvas, emulator, trace and ten routes exercised. Desktop canvas; phone acceptance limited to auth. |
| `apps/sandbox/src/main.ts`, `pool.ts` | Separate NDJSON execution service and worker-thread pool, QuickJS-WASM 0.32; expression, builder-code and autonomy execution. Uses sandbox-client protocol and egress capabilities. | Loopback 4300; no DB/Redis/S3 credentials supplied by this session's launcher. SANDBOX_POOL_SIZE=2 for local demo. Production boot requires SANDBOX_RUNTIME_VERIFIED. | Pool readiness passes and execution works through emulator. Full suite: 267 pass, one timing failure; isolated benchmark then passes. Production container isolation remains a separate acceptance gate. |
| `apps/egress/src/main.ts`, `server.ts` | Controlled HTTP, destination policy, DNS pinning, redirects, decoded response limits, workspace rate limits and capability validation. | Loopback 4400; EGRESS_TOKEN, EGRESS_CAPABILITY_KEY. Caller service secrets; NODE_USE_ENV_PROXY causes startup refusal. | Healthy; 222 deterministic tests pass, including SSRF coverage. Local demo has not sent an external webhook. |
| `apps/parser/src/wakeel_parser/app.py` | Python 3.12/FastAPI/Docling document conversion; warmed models in Docker image, page text and low-text image fallback. | Optional Compose profile, 4500, PARSER_TOKEN. Internal Docker network, read-only filesystem and tmpfs. Worker owns S3/model calls. | Not started or tested in this session. No uv/Python 3.12 environment prepared; large optional Docker/model build omitted. PDF/Office/image parsing is outside the verified demo path. |
| `apps/adapter-chatwoot/src/main.ts` | Reference Chatwoot ↔ Bridge adapter, event mapping, deduplication, signatures and handoff. Optional Redis or memory store. | Requires ADAPTER_PAIRS and authorized Chatwoot/Bridge credentials. Separate webhook service. | Source/tests present; not configured or started locally. Historical pilot is not a current acceptance result. |
| `apps/demo/src/main.tsx`, `src/server/main.ts` | Newer standalone shareable demo chat, streaming/rich cards, backed by Bridge rather than Studio sessions. | Vite 5174; server defaults to 4700. DEMO_API_URL, DEMO_BRIDGE_KEY, DEMO_PATH_TOKEN; needs configured agent/connection. | Present beyond the older architecture inventory. Not started: no authorized published local agent or Bridge credentials. No public URL created. |

### Shared packages

Except where specified, the library entry point is `packages/<name>/src/index.ts`. These are not standalone listeners and have no independent health endpoint.

| Package | Responsibility, dependencies and runtime needs | Tests and implementation status |
| --- | --- | --- |
| contracts | Zod 4 schemas, IDs, validation, errors and runtime/Bridge/trace shapes; Acorn parses expressions. No infrastructure. | 14 identified test files; consumed by the passing engine/API checks. Standalone suite not run. |
| config | Validated environment groups, redacted Secret wrappers, limits, sandbox settings and public brand metadata; contracts and Zod. | Four identified test files; all package typechecks pass. Values are loaded by the consuming app, not on a separate service. |
| db | pg/Drizzle schema, forward-only SQL, RLS scopes, role checks, crypto, repositories, object storage and test containers. DB URL; keyring/S3 supplied for related operations. | 20 test files: 314 pass, six Windows subprocess-harness failures. Real tenant-isolation/storage repository tests pass. |
| auth | better-auth sessions/passwords, CSRF, Redis sign-in limiter, key hashing and roles; db/config/contracts. | Three test files plus passing API auth integration and actual browser sign-up/sign-in. |
| engine | Pure deterministic turn/card state machine, triggers, variables and expressions; contracts only. I/O supplied through ports. | 479 tests pass, 99.65% lines. Concrete say/capture/choice path tested through real worker. |
| autonomy | Prompting, directive protocol, iteration, explicit tools/exits and automatic knowledge-search orchestration; contracts only. Worker supplies models/tools. | 425 tests pass, 99.25% lines. Real model acceptance not run. Recovery and carried-forward tool results are implemented. |
| sandbox-client | Typed NDJSON client, expression/code/autonomy ports and protocol; config/contracts/Zod. SANDBOX_URL supplied by caller. | One identified test file; exercised by the working runtime. |
| llm | AI SDK 7 adapters and model registry for OpenAI, Anthropic, Google and compatible providers; config/contracts. Workspace credentials resolved by caller. | Six identified test files. Local live connectivity blocked by absent workspace provider settings/keys. No paid calls made. |
| retrieval | Arabic normalization, parse quality, chunking, crawling, embedding and hybrid/fused/reranked search. Server entry `adapters/service.ts` integrates db and llm. | 369 deterministic tests pass, 99.62% lines. Real KB indexing/search blocked by empty demo KB and absent embedding/rerank credentials/configuration. |
| bridge | Idempotency helpers, envelopes, SSE/deltas, HMAC signatures and egress sender; contracts/Zod. Secret/egress dependencies are passed in. | Six identified test files; Bridge API integration included in 198 API tests. No live external delivery tested. |
| telemetry | Pino redaction, spans, metrics, usage, audit and no-op billing interface; contracts/db. Trace payload S3 supplied by worker. | Three identified test files. Worker metrics and actual trace UI verified; no claim that hard quotas or billing are complete. |
| evals | Assertions, gate/evaluation utilities; contracts/retrieval. Worker handles execution; model judging needs LLM. | Three identified test files. UI route loads; no paid evaluation run. |
| cli | `src/wakeel.mjs` eval CLI, contracts/tsx, API URL and scoped credentials. | One identified test file. Not invoked against a live agent. |
| ui | Shared React primitives, tokens, themes, effects, fonts and motion; contracts, Radix and lucide. No data fetching. | Four identified test files. Contrast and browser rendering checked. English font differs from the current user brief. |
| testing | Fake LLM/clock and synthetic/Arabic/bidirectional fixtures; contracts. | Two identified test files; fixtures exercised in emulator RTL tests. |

Test-file counts describe inspected `src`/`test` locations, not a claim that every package suite was executed. Studio also has browser tests and review scripts; parser uses pytest. `component-inventory.json` in the evidence directory records the inspected exports.

### Message lifecycle from source

1. `apps/api/src/routes/bridge/index.ts` mounts POST message/event routes. `bridge/auth.ts` verifies a scoped Bridge key, hashed secret, expiry/revocation and connection state, then establishes workspace/connection context. Zod validates route bodies and external IDs.
2. `inbound()` derives explicit or external-message idempotency keys and an operation/body fingerprint. Its workspace transaction upserts the end user, ensures the conversation, persists the user message/inbound event and planned turn response. Reusing a key with another body is `idempotency_mismatch`; a unique-key race rereads the original record.
3. After persistence, API enqueues a BullMQ `turn` job keyed by conversation ID. PostgreSQL remains authoritative if enqueueing or notification fails. Optional wait/SSE reads outbox/progress and Redis signals; readers also poll.
4. Worker `turn/index.ts` dispatches to `turn/drain.ts`. A pre-tenant lookup finds the workspace; a fenced 30-second lease with 10-second heartbeat serializes a conversation. Events drain in order, and an interrupted turn resumes from committed progress.
5. `loadDefinition()` loads the pinned version, or assembles draft documents. `followPublishedVersion()` checks the production target at turn boundaries and can migrate live conversations to the bot's current published version using `turn/version.ts`. Emulator/eval do not follow live publication. Thus "pinned forever" is not an accurate description.
6. `packages/engine/src/turn.ts` runs the deterministic state machine. Worker-supplied ports provide expressions, builder code, tables, AI cards, retrieval and Autonomous Nodes; I/O does not live inside the pure engine.
7. `apps/worker/src/turn/autonomy.ts` resolves node → bot → workspace model defaults, obtains workspace credentials, builds transcript/context, and calls `packages/autonomy/src/engine.ts`. Protocol output and allowed exits/tools/writes are validated. Automatic search is now implemented; "no implicit knowledge search" in older guidance needs reading alongside ADR-055.
8. LLM operations use `packages/llm/src/client.ts` and provider adapters, with call purpose/mode and usage context. They require configured workspace keys. This session used deterministic cards rather than substituting a fake model into the running platform.
9. `packages/retrieval/adapters/service.ts` and `src/search.ts` implement bot-scoped retrieval, identical Arabic normalization at index/query time, dense and lexical candidates, fusion, reranking, citations and retrieval traces. The service currently requires a workspace rerank model.
10. Code and model-generated run blocks go through `packages/sandbox-client` to the QuickJS service. Guest network requests go through egress with execution capability tokens. KB remote sources and webhooks also use egress. Typed table operations remain workspace scoped.
11. `drain.ts` commits each step under the lease epoch: conversation state, deterministic bot-message IDs, user writes, table receipts/progress and transactional outbox entries. Trace spans follow committed steps via `TraceBuilder` and `turn/trace-storage.ts`, with redaction and large payload storage.
12. Redis signals wake SSE readers and completion waiters. The janitor recovers unprocessed events or due deliveries if a queue wakeup is lost. Maintenance also handles eval recovery, KB sync, usage rollups/storage sampling and trace retention.
13. `apps/worker/src/webhook/deliver.ts` claims the ordered stream head, opens signing secrets, applies timestamped HMAC signatures, and sends through `packages/bridge/src/delivery.ts` → egress. Attempts persist; `schedule.ts` uses the contract retry schedule with ±20% jitter. Paused/disabled connections hold delivery; exhausted deliveries become dead/replayable. Ephemeral events older than 30 seconds are dropped.
14. Handoff commits handed-off state and an outbox event; the engine stops normal bot execution until an authorized release event resumes it. `bridge/operations.ts` and the Chatwoot adapter implement the integration side. Actual external handoff was not exercised locally.

## Running services and health

| Check | Status | Evidence |
| --- | --- | --- |
| Studio `http://127.0.0.1:5173/sign-in` | PASS | HTTP 200, actual Chromium rendering and successful sign-in. Use this exact origin; localhost is a different CSRF/CORS origin. |
| API `http://127.0.0.1:3000/health/live` | PASS | HTTP 200, status ok. |
| API `/health/ready` | PASS | HTTP 200 with database and Redis both ok; app role verified as app_rw. |
| API `/metrics` | PASS | HTTP 200, Prometheus response. |
| PostgreSQL/pgvector on 127.0.0.1:55432 | PASS | Healthy Compose service, 23 existing migrations applied to fresh DB, real worker turns persist. Image PostgreSQL 17 / pgvector 0.8.7. |
| Redis on 127.0.0.1:56379 | PASS | Healthy Compose service, API readiness, BullMQ processing and worker metrics. Redis 7.2.17 with AOF/noeviction. |
| RustFS `http://127.0.0.1:59000/health` | PASS | HTTP 200, version 1.0.5; bucket created. Browser Arabic text upload/complete/download returns identical bytes after local CORS configuration. Console port is 59001. |
| Sandbox `http://127.0.0.1:4300/health/ready` | PASS | HTTP 200, two live/ready runners, no busy/queued executions at health capture. |
| Egress `http://127.0.0.1:4400/health` | PASS | HTTP 200; SSRF suite also passes. |
| Worker `http://127.0.0.1:9100/metrics` | PASS | HTTP 200, queue-depth labels, maintenance jobs and actual turn completions. Worker has a metrics endpoint, not an invented `/health/ready` route. |
| Parser on 4500 | NOT TESTED | Optional parser not started; document conversion is not included in demo acceptance. |
| Real LLM / RAG / Chatwoot | BLOCKED | No local provider configuration, populated KB/reranker or integration credentials. |

The existing Compose project did not exist before this session. Ports 5432 and 9000–9001 belonged to unrelated projects, so Wakeelk uses its own ports and volumes. API, worker, sandbox, egress and Studio are left running. The session starts non-watching service entry points equivalent to the package `start` scripts with explicit local configuration; Studio uses its Vite entry point. Sandbox receives only its required settings, not the root development secrets.

Do not run root `pnpm dev` indiscriminately: it also attempts optional parser, adapter and demo projects. The core development selection is the five apps named in `PROJECT_GUIDE.md`. Bootstrap changes role passwords and privileges; do not rerun it on an initialized environment merely to restart services. No schema changes are required for a restart.

## Authentication and browser evidence

- Existing pages: sign-in, sign-up, new workspace and invitation acceptance, composed with `AuthLayout`. Sign-up creates a session and the first workspace flow works. Sign-in with the synthetic account also works. Password reset, email verification, SSO and Arabic UI chrome are not implemented/accepted by this local smoke test.
- Approved PNG mark/favicon assets come from `apps/studio/public/brand`; `packages/config/src/brand.ts` owns Wakeelk / وكيلك / wakeelk.org. No logo was redrawn.
- Both themes, saved theme persistence, self-hosted font loading and logo loading pass at 1440×900 and 375×900. Auth collapses to one column below 900px; the static workflow/chat preview hides. Screenshots were opened and visually inspected. No horizontal auth overflow was measured.
- Current English font is IBM Plex Sans; Arabic uses IBM Plex Sans Arabic. Plus Jakarta Sans from the latest user brief is absent. ADR-054 explicitly retained IBM Plex; this is a documented brief/repository mismatch, left unchanged as requested.
- The auth preview is HTML/CSS with shared theme tokens, not separate light/dark background artwork. No additional approved visual-reference images were found in the repository. Exact matching to references supplied elsewhere remains unverified.
- The synthetic demo passed account/workspace/bot creation, draft save, a greeting, Arabic choice routing, bilingual response and subsequent sign-in. Ten routes loaded: workspace/Bots, canvas, Knowledge, Tables, Connections, Conversations, Evals, Versions, General settings and Model settings. They reported no uncaught page errors or HTTP errors in the final route smoke. Empty list rendering does not establish KB, integration or eval execution.
- Trace E2E verifies actual step display, selecting a card from its span, details and clearing the execution overlay after an edit. Error trace, test-user editing and Run from here/reset also pass on isolated reruns.
- Final authenticated canvas/emulator browser check records zero console errors, zero uncaught page errors and zero HTTP error responses. Final health checks again returned HTTP 200 for API readiness, sandbox readiness, egress, worker metrics, Studio and RustFS; all three Compose dependencies remained healthy.
- Chromium is the browser tested. Firefox/Safari/Edge and workspace screens at phone width are NOT TESTED. The full 625-shot historical visual suite was not rerun.

## Tests executed in this session

Raw logs and screenshots are local and ignored under `test-results/onboarding/`. No historical result below is being reported as a fresh run.

| Command or verification | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | PASS, existing lockfile unchanged. |
| `pnpm typecheck` | PASS, 23/23 Turbo tasks. |
| `pnpm check` | FAIL. First attempt hit a transient native Biome spawn failure; subsequent launch works. Current run stops at 840 Biome errors, largely Windows CRLF against repository LF formatting; no format-all performed. Five warnings/nine informational diagnostics also reported. The combined test matrix therefore did not run through this command. |
| `pnpm exec biome lint . --max-diagnostics=10` | PASS exit 0, five warnings/nine infos; semantic lint separated from formatting. Both custom token-only and no-dynamic-code checks were also invoked without reported violations. |
| `pnpm licences` | FAIL current checkout comparison. Separate read-only generation confirms the 473 installed packages' notices match exactly after normalizing CRLF to LF. No denied-package failure was printed; this is not evidence of a newly prohibited dependency. |
| Engine | PASS, 20 files / 479 tests, 99.65% line coverage. |
| Autonomy | PASS, nine files / 425 tests, 99.25% line coverage. |
| Retrieval | PASS, eight files / 369 tests, 99.62% line coverage. Real-model golden evals not run. |
| API | PASS, 21 files / 198 tests, including real disposable PostgreSQL/Redis integration and auth/Bridge contracts. |
| DB | FAIL overall: 19 files pass, one fails; 314 tests pass, six fail. All failures are `test/no-raw-pool.test.ts`, which uses spawnSync on extensionless `.bin/biome`; Windows returns no normal subprocess status/output. Do not interpret its two permissive passing assertions as proof of lint enforcement. |
| Studio unit | PASS, 28 files / 401 tests. |
| Egress | PASS, four files / 222 tests, including SSRF tests. |
| Sandbox | Initial suite FAIL: 17 files pass, one fails; 267 tests pass, p50 overhead 6.8717 ms fails the <5 ms benchmark. Later isolated benchmark PASS (one selected test, 43 excluded). No full-suite green result claimed; adversarial QuickJS assertion messages were also logged during suite execution. |
| `pnpm ui:contrast` | PASS, all 58 theme pairs. |
| Auth browser script | PASS both themes/two widths, assets/fonts, persistence, no page errors or missing requests in final capture. |
| Existing canvas/emulator E2E selection | First combined run: three pass/four fail while integration suites ran. Isolated trace case then passes; isolated remaining three cases pass, without retries or code changes. All seven selected cases have a passing execution, but the initial combined run remains recorded as failed. |
| Dedicated fixture and ten routes | PASS, final `demo-smoke.json`; real API/worker, not route mocks. |
| Browser S3 upload/complete/download | Initially FAIL missing CORS; after local bucket configuration PASS with identical Arabic/bilingual bytes. The smoke script's empty-JSON completion request was corrected before the passing run. |
| Parser pytest, full screenshot/motion/performance matrix, paid model evals, external Chatwoot acceptance | NOT TESTED. No paid model call or external customer-visible action performed. |

Testcontainers creates disposable infrastructure separate from development volumes. The API and DB suites were expensive on this host (roughly 7–8 minutes each) and reduced interactive timing margins. Run these suites separately from the presentation.

## Demo readiness and historical issues

### Priorities

| Priority | Issue and present status | Action |
| --- | --- | --- |
| P0 for an AI/RAG presentation | No configured local provider keys/defaults, populated knowledge or reranker. Deterministic demo works; autonomous answers/search are BLOCKED. | Configure an authorized test provider/workspace and agree model cost exposure before calls. Populate isolated KB and verify a real grounded answer/trace. |
| P0 if the planned demo requires public chat or Chatwoot | No local published version/Bridge connection/demo server/Chatwoot credentials. | Obtain explicit publication/external-message authorization and test credentials; do not use production pilot resources as a substitute. |
| P1 for document ingestion | Optional parser absent. Browser object upload now works, but PDF/Office conversion and embedding are unverified. | Build/run isolated parser and verify its models/health if document ingestion is in scope. Text/URL ingestion can avoid parser, but still needs embedding/rerank setup for useful search. |
| P1 operational | Concurrent integration testing caused browser timing failures and a benchmark miss; isolated reruns pass. | Keep heavy test jobs stopped during demo; use one browser and the prepared fixture. |
| P1 for timeout-triggered flows | Historical repeated inactivity issue remains supported by code inspection: janitor selects expired waiting conversations; timeout turns do not touch activity and expiry is recomputed from old activity. | Avoid timeout-triggered presentation paths; add a focused regression before changing expiry semantics. Not reproduced dynamically in this session. |
| P2 | English font differs from latest approved brief; auth references/background art unavailable for exact comparison. | Decide typography/reference reconciliation after the demo-critical path; do not redesign during onboarding. |
| P2 demo / engineering check blocker | CRLF formatting/licence comparison and Windows lint subprocess harness leave aggregate checks red. | Resolve platform tooling separately; preserve source behavior and security assertions. `.gitattributes` currently only protects Linux shell scripts. |

There is no remaining startup P0 for the verified deterministic path. Model-dependent or external demo requirements remain blockers rather than passes.

### Historical findings reassessed

- Eval judge reasoning budget: the old 16-token issue is addressed in current `apps/worker/src/eval/judge.ts` with a 4096-token cap, structured verdict/reason and explicit unavailable errors. Real-model acceptance was not remeasured.
- Autonomy protocol: current engine implements recovery for conversational text before an exit and retains bounded earlier tool results (`TURN_RESULTS_MAX_CHARS=36000`). ADR-063 is still marked proposed. The historical 221/240 measurement is not a current model score.
- Automatic KB search, streamed text deltas and richer demo messages exist beyond the November 15 release inventory. ADRs 055/062/063/064 and source refine older descriptions; a feature's presence does not prove its real-model quality gate.
- Sandbox/egress/parser: implementation guards and tests exist, and webhook/crawler/guest egress wiring has advanced beyond early review checklists. Production gVisor enforcement, outbound firewall and parser network-isolation acceptance are not established by this Windows smoke.
- Backup/restore: no current completed scheduled-PITR/restore-drill evidence was found in the inspected runbooks. The November release records a manual dump and outstanding acceptance. No production inspection or modification performed.
- Chatwoot: implementation exists and a historical test-inbox pilot is documented. Its README still describes limitations/full acceptance gaps. No fresh local integration or live-traffic approval established.
- Quotas/analytics: usage recording, rollups and no-op billing are implemented. Historical build-plan quota/usage/analytics tasks should not be presented as complete merely because the corresponding phases appear in planning docs; expected quota/analytics UI modules are not part of the inspected route tree.

## Recommended local presentation path

1. Open `http://127.0.0.1:5173/sign-in`; use the synthetic local account stored only in the ignored private credentials file. Never paste its password or browser session into reports.
2. Open the dedicated disposable workspace and bot: `http://127.0.0.1:5173/w/ws_01m8mwabz2dsdcfc69e84qna4c/b/bot_01m8mwaekhbzer51szwejz08h1`.
3. Show the three-node draft, open Test, send `مرحبا`, then choose `تتبع الطلب`. The greeting and order-status answer are deterministic, bilingual fixtures; describe them accurately.
4. Open a completed turn's trace and select its steps. Show variables, autosave and theme switching if useful.
5. Navigate Knowledge, Tables, Connections, Conversations, Evals, Versions and settings as product surfaces. The prepared workspace has no published versions or configured live integration. Do not imply empty screens prove the associated workflow.
6. If showing object upload, the browser upload path is verified against the local bucket. Do not promise a parsed/indexed answer without parser/model prerequisites.

## Next actions and session continuity

1. Confirm whether the presentation needs real autonomous/RAG behavior, public chat, Chatwoot or publication. These paths require credentials/configuration and the user's specified authorization boundaries.
2. Configure only an isolated test workspace/provider and run one approved-cost real-model turn plus grounded search if AI is needed. No paid evals have been run so far.
3. Prepare parser only if document conversion is required; otherwise keep the demonstrated deterministic path available as fallback.
4. Fix repeated inactivity behavior with a failing regression and a reviewed state/expiry decision before demonstrating timeout handoff.
5. Repair Windows test-launch/line-ending ergonomics and rerun affected aggregate checks. Do not rewrite the application or weaken security tests to make them pass.
6. Keep production acceptance work separate: gVisor/firewall/parser isolation, backups/restore, external penetration/security acceptance and real Chatwoot/model gates.

The concise companion handoff is `docs/runbooks/local-demo-session.md`. Evidence, launch/smoke helpers, private synthetic credentials, browser session and screenshots are under ignored `test-results/onboarding/`; they are local artifacts, not material to commit. Reuse this baseline in the ongoing session and retest affected areas after subsequent changes.
