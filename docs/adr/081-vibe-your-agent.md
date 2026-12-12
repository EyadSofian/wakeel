# ADR-081 — "Vibe your AI agent": a website and documents to a live agent in minutes

**Status:** accepted in part (Eyad, 2026-12-10, second message: §10). Open: trial model costs (§6) and merging Studio v2 (§7.4).

**Would change:** `docs/02-product-thesis.md` §2 "Not for (now): non-technical marketers who want a bot from a URL in five minutes" and §5 "Never: native channels"; the onboarding after sign-up; the Architect (ADR-079 §3).

## 1. Context

Eyad set the company's line on 2026-12-10: **vibe your AI agent**. A business signs up, drops its documents and its website address, and the platform reads every page, indexes and embeds it, and hands back an agent that answers anything about the company, personalised to each person it talks to, which can then be connected to Facebook, Instagram, WhatsApp and the rest. The experience should feel premium and enterprise: the agent visibly assembles itself while the person watches.

What already exists on `main` or in open pull requests:

| Piece | Where | State |
|---|---|---|
| Website crawl, sitemap and single-URL sources, through egress, robots-aware, polite | `packages/retrieval`, `apps/worker/src/kb/sources.ts`, `KnowledgeSource` in contracts (`maxPages` ≤ 1000, default 100) | on `main` |
| File upload, parsing, chunking, Arabic-normalised hybrid search, embeddings | `apps/parser`, `packages/retrieval` | on `main` |
| Agent spec, LangGraph runtime, the Architect (description + knowledge → full agent), Build/Test/Runs Studio | ADR-079, PRs #208–#215 | **open, not merged**; production runs the old Studio |
| Email verification before a workspace exists | #216 | on `main` |
| Bridge API, signed webhooks, reference Chatwoot adapter (Chatwoot itself connects Facebook, Instagram, WhatsApp) | `packages/bridge`, `apps/adapter-chatwoot` | on `main` |
| End-user attributes (name, language, anything a channel sends) | `UserData`, end users table | on `main` |
| Billing and entitlements | ADR-077 (Paddle) | accepted, not built |

So most of the engine is there. What is missing is the **first ten minutes**: one place to drop a site and files, a pipeline that waits for the knowledge to be ready and learns the company from it before writing the agent, a build screen people want to watch, model usage for people who have no API key yet, and channels.

## 2. The flow

After sign-up and email verification, a new workspace lands on **Vibe**, not on an empty home:

1. **One screen.** "Your website" (one address), "Your documents" (drop zone), and an optional line "What should it do?" (default: answer customers' questions and capture leads). One button: **Build my agent**.
2. **The build, live.** The screen turns into the build view. Every line is a real event, with real numbers, in order:
   - Reading your website — pages found, pages read (from the crawl job).
   - Reading your documents — files parsed.
   - Learning your business — passages indexed and embedded.
   - Getting to know your company — the company profile (§3) as it is extracted: name, what it sells, who it sells to, tone, languages.
   - Writing your agent — instructions, specialists, starters and tests (the Architect).
   - The agent's graph assembles node by node as each part is written; counters tick; a progress rail fills. Motion comes from `motion.ts` tokens, respects reduced motion, and stays inside the ADR-080 visual system (no glass, no glow).
3. **Ready.** The agent greets the person in a test chat beside the graph, with the starters it wrote. Three next steps: **Share a link** (a hosted chat page), **Add to your website** (one script tag), **Connect channels** (§5). Build, Knowledge and the rest stay one click away for people who want to go further.

A failure at any step says what happened and how to fix it (a site that blocks robots, a scanned PDF with no text, no model key), and the steps that worked are kept.

## 3. Learning the company (personalisation, part 1)

Before the Architect writes anything, a **company profile** is extracted from the indexed knowledge: the home and about pages, the most central passages, and the documents' titles. It is stored on the agent (a `profile` block in the spec: name, offering, audience, tone, languages, contact and hand-over details, top questions) and shown in Build for the person to correct. The Architect writes instructions from the profile, so the agent introduces the company correctly from its first message. Facts still come only from knowledge at answer time; the profile sets voice and scope, it is not a source of prices.

## 4. Knowing the person (personalisation, part 2)

Channels already send who is talking (name, language, phone or page-scoped id). The agent receives these as end-user attributes, greets by name, answers in the person's language and dialect, and can remember what they said they want (course, budget, city) in `UserData` across conversations. Nothing a person says is ever placed in the system prompt (CLAUDE.md §9); attributes reach the model as data.

## 5. Channels

Options:

- **A. Native channels now.** Wakeelk connects Facebook Messenger, Instagram and WhatsApp Cloud API itself. Needs a Meta app, business verification and app review, per-tenant page and number onboarding, token storage and refresh, webhook verification, the 24-hour messaging window and templates. Weeks of work and an external review we do not control.
- **B. Through Chatwoot only.** The reference adapter exists; Chatwoot already connects every Meta channel. Fast, but the business must run Chatwoot, which contradicts "in minutes".
- **C. Staged (recommended).** Day one: the hosted chat link and the website widget (both are Bridge clients we run). Next: Chatwoot in one click for teams that have it. Then **first-party Meta adapters** (`apps/channel-meta`): Messenger and Instagram first, WhatsApp Cloud API after, each a Bridge client operated by us, so the runtime, handoff and traces stay exactly as they are and channels remain a layer, not a rewrite. Meta app review starts in parallel on day one, because it is the long pole.

C changes the thesis's "never native channels" to "channels are first-party Bridge adapters". The Bridge stays the product's spine.

## 6. Who pays for the model during a trial

A new sign-up has no OpenAI key, and today Create stops with "add a model key first". For vibe to work in minutes the platform must pay for the trial: platform keys (already supported by `createLlm`: `platformKeysAllowed`) switched on for trial workspaces, with hard caps (for example 1 agent, 200 pages crawled, 20 MB of documents, 300 test messages, 14 days), metered and not billed (test traffic is never billed, CLAUDE.md §9). Bring-your-own-key and paid plans follow ADR-077.

## 7. Decisions for Eyad

1. **Thesis:** the primary user becomes the business owner or marketer who wants an agent from a website in minutes, with builders still served by Build. Yes / no.
2. **Channels:** A, B or C (recommended C, with Meta app review started now).
3. **Trial models:** platform-paid with caps (recommended), and which caps.
4. **Studio v2:** merge #208–#215 first; vibe builds on it (production now runs `main`, which has the old Studio).

## 8. Build order, once decided

1. Merge the Studio v2 stack (#208–#215).
2. Trial entitlements and platform keys for trial workspaces (ADR-077 slice).
3. The vibe pipeline in the worker: one job that creates the agent, adds the crawl and file sources, waits for ingestion, extracts the profile, runs the Architect, and emits ordered progress events; an API to start it and an SSE stream to follow it.
4. The Vibe screens: input, live build, ready. Screenshot and motion review.
5. Hosted chat link and website widget.
6. Personalisation: profile in Build; end-user attributes in the runtime prompt as data; `UserData` memory tool.
7. Channels per §5.
8. Evals: the profile and first answers on real company sites in Arabic and English, gated as AI-layer changes (ADR-056).

## 9. Consequences

- The thesis, the "never" list and the marketing site's promise all change; the site's copy should move to "Vibe your AI agent" when step 4 ships.
- Trial model spend becomes a platform cost to cap and watch.
- Native channels bring Meta's policies (review, messaging windows, data handling) into scope.

## 10. Eyad's answers (2026-12-10)

"Vibe your agent, then simulate it and talk to it. If they like it, they add tools — human hand-off, web search, send email, send broadcast, whatever. Then publish, then the connectors page: Chatwoot by entering its access token and details; WhatsApp like other platforms do, by entering the App ID, the Phone Number ID and so on. Professional, strong, enterprise in design, backend and AI layer."

This settles:

1. **Thesis:** yes. The product is "vibe your AI agent"; the journey is vibe → test → add tools → publish → connect.
2. **Channels:** connectors configured in the Studio with the customer's own credentials. This is option C without our own Meta app review, because the customer brings their Meta app:
   - **Chatwoot:** base URL, account id, inbox, access token. The platform registers its webhook and replies through Chatwoot's API. The existing `adapter-chatwoot` logic moves inside the platform (per-workspace connectors stored in the database with secrets encrypted, instead of one deployment-wide `ADAPTER_PAIRS`).
   - **WhatsApp Cloud API:** App ID, App Secret, Phone Number ID, WhatsApp Business Account ID, a permanent access token, and a verify token we generate. The platform shows the callback URL to paste into Meta, verifies Meta's handshake and every request's `X-Hub-Signature-256`, and sends through the Graph API via egress.
   - Every connector is a first-party Bridge client: runtime, hand-off and traces are unchanged.
3. **Tools catalogue** (each one declared on the agent, CLAUDE.md §9): human hand-off (exists), web search (ADR-060, through egress), send email (tenant's own SMTP or provider key), send broadcast (WhatsApp template messages to a list, only through a connected WhatsApp number and only with approval), plus the existing HTTP, table and code tools.

Build order (§8) becomes: vibe screens and pipeline → tools catalogue → connectors (Chatwoot, then WhatsApp) → hosted link and widget → personalisation memory → evals.
