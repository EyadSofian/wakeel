# p23-4 Platform pages: describe Studio v2, not the card canvas

The Platform section still described the canvas Studio that ADR-079 removed: "Autonomous nodes",
"Standard nodes run their cards in order", the emulator "beside the canvas", traces of "nodes and
cards", and six screenshots of the old Studio (one of them showed model keys, which customers no
longer add). This pass rewrites the nine Platform pages, the claims behind them and the product shots
around the Studio in PR #242 (two-zone Build, ADR-086).

Screenshots: `p23-4-platform-pages/` (full pages at 1440, English and Arabic: index, Studio,
Specialists and tools, Test and runs, Bridge API). The marketing site is light only.

## First pass (the site on `p23-1-site-redesign`)

| Check | Result | Evidence |
|---|---|---|
| Pages describe a product that exists | fail | `/platform/autonomous-engine/` described exits, Standard nodes and an engine that validates exits; `/platform/traces/` "the nodes and cards that ran" and "replay against a draft"; tables "through cards"; evaluations "which node it ends in", "code cards are blocked" |
| Product shots show today's Studio | fail | `canvas.jpg`, `agent.jpg`, `trace.jpg`, `rtl.jpg`, `versions.jpg` were canvas-era; `models.jpg` showed provider keys; the Platform index hero was `canvas` |
| Claims registry matches the code | fail | `standard-node`, `autonomous-node` and `emulator` describe the removed engine; the `studio` row cited `apps/studio/src/canvas` |
| Copy elsewhere on the site | fail | the general FAQ ("the emulator runs your draft beside the canvas"), integrations and solutions ("a Run code card", "a code tool on an Autonomous node"), security ("leave through declared exits"), the home handoff timeline ("a handoff card or exit runs") |
| Index lead | fail | "Design conversations and decide where a model may act"; "a runtime that runs turns" |
| No sparkle icon | fail | the Autonomous nodes page used the `sparkles` icon |

## After

| Check | Result | Evidence |
|---|---|---|
| Pages describe the new Studio | pass | Studio: website + files + description, the Architect proposes and you apply, edit on the graph, Add component says what each part needs, test then publish. Specialists and tools: main agent, specialists that see only their task, the five tool kinds the catalogue offers (knowledge, table, HTTP request, code, handoff), "Ask a person before it runs", per-reply limits |
| Every statement checked against code | pass | approvals (`approval` on tools, Approve/Reject in Test and Runs), specialists cannot use approval tools (ADR-079 notes), up to two fallback models (`fallbacks.max(2)`), limits 12/24/120 s (`AgentLimits`), table `read`/`read_write`, handoff carries a reason only (`summary: ""` in `apps/worker/src/agent/turn.ts`, so "summary" was removed everywhere), connections pin a version |
| Honest about gaps | pass | Evaluations: "run through the API today; the Studio does not have an evaluations screen yet". Versions: "each connection answers with the version you choose" (no version list in the new Studio) |
| Slugs | pass | `autonomous-engine` → `agents-and-tools`, `traces` → `test-and-runs`; permanent redirects for both, English and Arabic, in the `Caddyfile` |
| Shots | pass | `build-graph`, `tool-approval`, `test-run`, `deliveries` re-cut from the PR #242 baselines (sidebar cropped, fictional store only); six canvas-era files deleted; sources and crops in `docs/marketing/asset-sources.md` |
| Shots that were rejected | pass | Runs baseline (has a training-course question), Add component dialog (blurred backdrop reads as glass), RTL Build (agent screens untranslated) |
| Claims | pass | `specialists`, `declared-tools`, `test-chat` replace the three engine claims in `claims.ts`, `feature-claims.md`, plans and commercial; `studio`, `tables`, `versions`, `traces` (now "Runs"), `evaluations`, `sandboxed-code`, `trace-redaction` reworded |
| English and Arabic agree | pass | same nine pages, same steps, examples, limits and FAQs; Arabic in فصحى; "التحويل إلى موظف" for handoff to match the plan sheet |
| Regression guard | pass | new Playwright test: no Platform page in either language says canvas, node(s), card(s), emulator, اللوحة, عقدة, بطاقة or المحاكي |
| Index | pass | lead: "a Studio where you describe and shape an agent, a runtime that answers each message and records every step"; Build group: "Describe the agent, then decide what it may use." (`index-en-1440.jpg`) |
| Layout | pass | no overflow at 320, 390 and 1440 on all 88 pages (existing test); full-page shots reviewed in both directions; the Arabic pages read right to left with the product shot inside its frame |
| Dead code | pass | removed unused home strings (`overview`, `build`, `languages`, `observe`), the two node preview components and their `.mk-node` CSS, and the `sparkles` icon |

## Not done here

- Product shots show the Studio's English UI on the Arabic pages too: the agent screens are not
  translated yet, so there is no Arabic shot to use.
- The Caddy redirects were not run locally (no Caddy binary here); they use the stock `redir`
  directive and should be checked on the first preview deploy.
- Evaluations for agents run through the API on the same worker path as live turns; node and exit
  assertions do not apply to agents. A Studio screen is step 8 of ADR-079 §6.
