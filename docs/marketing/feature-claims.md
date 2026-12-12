# Feature claims registry

Checked against `main` at `1978d875` on 2026-12-01; the Studio rows (`studio`, `specialists`, `declared-tools`, `tables`, `test-chat`, `versions`, `traces`, `evaluations`) re-checked against the Studio v2 branch `p23-2-studio-simplify` (PR #242) on 2026-12-12, after the card canvas was removed (ADR-079). The typed mirror is `apps/marketing/src/content/claims.ts`; a unit test fails if an id there is missing here. The site may only describe a capability through its entry.

## Status vocabulary

| Status | Meaning | May appear as a plan entitlement |
|---|---|---|
| **Preview** | Implemented on `main` with tests, running in the private pilot. Not yet a generally available service: the pilot is not approved for live traffic (`docs/pilot/majed/README.md` §4) and production gaps remain (sandbox isolation, backups: `docs/runbooks/releases/2026-11-15-phase-12.md`). | Only after the owner approves the entitlement list |
| **Planned** | Designed (build plan, ADR) but not on `main`. | No |
| **Not offered** | Outside the product by decision (`docs/02-product-thesis.md` §5 "Never"), or not built and not planned. | No |

The whole product is described publicly as **in private preview**. No page says "generally available", "production-ready" or gives an uptime figure.

## Registry

| Id | Capability | Evidence on `main` | Status | Limits to state | Permitted public wording |
|---|---|---|---|---|---|
| `studio` | Agent builder: create from a website, documents and a description; the Wakeelk Architect drafts and edits the agent on request (changes reviewed before they apply); the agent shown as a graph with an Add component catalogue and a settings drawer (ADR-079, ADR-086) | `apps/studio/src/agents` (`CreateAgent`, `BuildScreen`, `Architect`, `AgentGraph`, `AddComponent`, `Inspector`), `packages/contracts/src/agent-spec.ts`, `apps/studio/tests/__baselines__/agent-*` | Preview | Desktop-first; phone layout is not supported for building | "Describe an agent and attach documents; the Architect drafts the agent, its specialists and tools as a graph you can edit." |
| `specialists` | A main agent hands separate jobs to specialist agents, run as tools with an isolated context; only the specialist's answer returns | `packages/agents` (sub-agents), `AgentSpec.subagents`, ADR-079 §1 | Preview | A specialist cannot use a tool that needs approval | "A main agent hands separate jobs to specialist agents; each sees only the task it is given and returns its answer." |
| `declared-tools` | Every tool is declared on the agent (knowledge, table, HTTP request through egress, code in the sandbox, handoff); inputs are checked; a tool can require human approval (run pauses with Approve and Reject); per-reply limits on model calls, tool calls and time with an honest stop message | `AgentSpec.tools`, `packages/agents/src/tools.ts`, `humanInTheLoopMiddleware` (ADR-079 implementation notes), `AgentLimits` | Preview | Model output can still be wrong; no accuracy figures | "The agent calls only the tools listed on it, and a tool can wait for a person to approve it before it runs." Never claim accuracy figures. |
| `sandboxed-code` | An agent's Code tool runs JavaScript in an isolated sandbox; HTTP request tools reach the outside only through the egress service | `apps/sandbox`, `apps/egress`, `docs/security/sandbox-review.md` | Preview | Production sandbox isolation is an open gap | "Code runs in a separate sandbox; outbound requests go through an egress service that blocks private addresses." Do not say "secure" without qualification. |
| `knowledge-bases` | Files, text, single URL, sitemap and crawl sources; scheduled re-sync; hybrid search with rerank; citations; chunk inspector | `packages/contracts/src/platform.ts` (`KbSourceConfig`), `packages/retrieval`, ADR-039–043 | Preview | Rerank needs a configured rerank server; sitemap up to 1,000 pages | "Ground answers in your own documents and pages, with the passages each answer used." |
| `arabic-retrieval` | Arabic normalisation applied identically at index and query time; dialect and code-switched eval sets | `packages/retrieval/src/arabic.ts`, CLAUDE.md §11 | Preview | Engineered and tested, not perfect | "Arabic-aware search, engineered and tested with Egyptian, Gulf and mixed Arabic–English text." Never "perfect Arabic". |
| `tables` | Typed tables with filters, edited in the Studio and given to an agent as a Table tool (read, or read and write) | `packages/db/migrations/0018_tables.sql`, ADR-047, ADR-048, `TableToolSpec.access` | Preview | — | "Typed tables your agent can read, and update where you allow it, through a table tool." |
| `test-chat` | Test chat on the draft: each step streams as it runs, the graph lights the working part, approvals can be answered; test traffic flagged and never billed | `apps/studio/src/agents/TestScreen.tsx`, `Timeline.tsx`, ADR-079 §3, ADR-082 | Preview | — | "Chat with the draft and see each step as it runs, before anyone else sees it." |
| `versions` | Immutable published versions; Publish in the Studio; each Bridge connection pins the version it answers with; roll back and restore through the API | `packages/db/migrations/0012_versions.sql`, `apps/api/src/routes/versions.ts`, ADR-036, `apps/studio/src/agents/AgentLayout.tsx` | Preview | The new Studio has no version list yet; compare and roll back are API-only | "Publishing creates a version that never changes; each connection answers with the version you choose." |
| `bridge-api` | Inbound REST; async signed webhooks; sync `wait`; SSE stream | `apps/api/src/routes/bridge`, `packages/contracts/src/bridge.ts`, ADR-005, ADR-028, ADR-062 | Preview | Channel delivery is the customer's system | "Send user messages in over HTTP; receive replies by signed webhook, by waiting on the request, or as a stream." |
| `signed-webhooks` | HMAC-signed, retried, ordered delivery with delivery log | ADR-028, `0009_webhook_deliveries.sql` | Preview | — | "Signed, retried webhook delivery with a delivery log." |
| `handoff` | Handoff request and release; bot stays silent while handed off | `packages/contracts/src/bridge.ts` (`handed_off`), ADR-029 | Preview | Wakeelk is not an inbox | "The bot pauses and your inbox takes over; releasing the handoff resumes automation." |
| `conversation-history` | Conversation log per bot | `apps/api/src/routes/conversation-history.ts` | Preview | — | "Review past conversations." |
| `traces` | Runs: every reply (live and test) with its steps (searches, model calls with tokens, tool calls with input and output, timings); a Problems filter; runs waiting for approval | `0008_trace_spans.sql`, ADR-026, ADR-049, `apps/studio/src/agents/RunsScreen.tsx` | Preview | Retention per ADR-049; redaction of secrets | "See each step of every reply: the searches, model calls and tool calls, with their time and tokens." |
| `evaluations` | Eval suites with turn assertions (reply text, tool called, handoff, grounded, judge), run against a draft or version through the API; agents run on the same worker path | `0023_evals.sql`, `apps/api/src/routes/evals.ts`, `apps/worker/src/eval/run.ts`, ADR-053 | Preview | No evaluations screen in the new Studio yet (ADR-079 §6 step 8); node and exit assertions do not apply to agents; judge assertions are unreliable on reasoning models | "Write test cases for an agent and run them before you publish." |
| `usage-metering` | Usage events and daily roll-ups; test traffic is flagged and excluded from conversation counts | `0011_usage_events.sql`, `0021`, `0022`, ADR-051 | Preview | No billing integration (`noOpBillingAdapter`) | "Usage is measured per workspace; test and evaluation traffic is not counted as conversations." |
| `hard-caps` | Per-workspace quota with hard cap and `quota_exceeded` | Build plan 11.2 🔒; no `quota.ts` on `main` | **Planned** | — | Do not mention as available. May say "planned" on the security/roadmap context only. |
| `model-providers` | Anthropic, OpenAI and Google adapters; models listed in `packages/llm/src/models.json` | `packages/llm/src/adapters.ts`, `models.json` | Preview | Registry lists Anthropic and OpenAI chat models and an OpenAI embedding model; the Google adapter exists but no Google model is in the registry; OpenAI-compatible endpoints fail closed until an egress transport exists | "Choose from the Anthropic and OpenAI models in the platform's registry; other providers are added on request." See the owner decision below. |
| `managed-models` | Models run on Wakeelk's provider keys, included in the plan (owner decision 2026-12-12: customers never bring model keys) | Platform-managed models workstream (replaces ADR-010 workspace keys) | Preview — publish only once platform-managed models ship | Metered as AI turns against the plan allowance | "Models are included in your plan; you choose the model, with no API keys to set up." |
| `chatwoot-adapter` | Reference adapter: Chatwoot agent bot ⇄ Bridge, handoff notes, assignment | `apps/adapter-chatwoot` | Preview (reference adapter) | Text, images, files, locations, choices; Chatwoot failures retried; not an official Chatwoot partnership | "A tested reference adapter connects a Chatwoot inbox." |
| `members-roles` | Workspaces, members, four fixed roles, API keys, audit log | `apps/api/src/routes/members.ts`, `audit.ts`, `docs/security/rbac.md` | Preview | Fixed roles only | "Workspaces with members, fixed roles, scoped API keys and an audit log." |
| `tenant-isolation` | Postgres row-level security on every tenant table, two-tenant tests | ADR-004, CLAUDE.md §6 | Preview | — | "Every workspace's data is separated in the database by row-level security, tested on every table." |
| `trace-redaction` | Secrets never logged or traced | CLAUDE.md §9, redaction tests | Preview | — | "Secrets are kept out of logs and runs." |
| `sso` | Single sign-on | Product thesis "Later" | Not offered | — | Do not mention. |
| `native-channels` | Wakeelk-owned WhatsApp, web chat, etc. | Thesis "Never" | Not offered | — | "Your channels stay in the tools you already use." |
| `inbox` | Agent inbox / helpdesk | Thesis "Never" | Not offered | — | "Wakeelk is not an inbox." |
| `voice` | Voice agents | Not planned | Not offered | — | Do not mention. |
| `workflow-automation` | General automation | Thesis "Never" | Not offered | — | Point to n8n, Make and similar via webhooks. |
| `dedicated-instance` | Dedicated instance in a chosen region | Thesis §3.7, "Later" automation | Planned | Manual ops task | Enterprise copy may say "discuss deployment requirements", not promise a region. |

## Words never used

SOC 2, ISO 27001, HIPAA, GDPR certified/compliant, 99.9…% uptime, zero retention, unlimited (agents, conversations, tokens), guaranteed savings, customer counts, "trusted by", partner, official integration, native omnichannel, voice, SSO, integrated inbox, model parity, production-ready.

## Owner decision, 2026-12-01: integration statuses

The owner reviewed the preview and ruled that the directory shows no "Planned" or "Not supported" labels: every listed platform is presented as connectable. The directory now uses three statuses:

| Status | Meaning | Entries |
|---|---|---|
| Ready to use | Works without custom code | Chatwoot (reference adapter), OpenAI, Anthropic (models in the registry) |
| API connection | Through the Bridge API, webhooks or the platform's own API; set up with the customer | All channels, inboxes, CRMs, stores and tools |
| Added on request | A model provider whose models are added to the customer's registry when asked | Gemini, Mistral, DeepSeek, xAI, Meta Llama, Cohere, Groq, OpenRouter, Perplexity, Azure OpenAI, Together, Hugging Face, Ollama |

What "on request" takes in the code, so the commitment can be met: Gemini needs registry entries only (the Google adapter exists). Providers reached through an OpenAI-compatible base URL (Groq, OpenRouter, Together, DeepSeek, Mistral, xAI, Azure OpenAI, Ollama and similar) currently fail closed in `packages/llm/src/adapters.ts` until model calls can go through the egress service; enabling them is an AI-layer task with its own ADR. Cohere has an adapter case that is not configured.
